import { DurableObject } from "cloudflare:workers";
import {
  COMPOSE_LINE_H, COMPOSE_W, createBitmap, encodeBitmap, parseClientMsg, publicNicknameAllowed, publicTextAllowed,
} from "@dualscreen/shared";
import {
  RelayError, isObject, parseHello, parseSafetyFrame, type Drawing, type Lease, type Member, type Room,
} from "../../shared/relay/publicProtocol";
import { bearer, drainPublicAlerts, hex, publicError, publicNetwork, publicServices, type PublicBindings } from "./publicServices";

const CHECK_MS = 15_000;
const HELLO_MS = 8_000;
const HEARTBEAT_MS = 55_000;
const MAX_PEERS = 40;
const MAX_NETWORK_PEERS = 16;
const REQUEST_ID = /^[a-zA-Z0-9_-]{6,40}$/;
const DRAWING_ID = /^[a-zA-Z0-9_-]{1,64}$/;
const BLANK_DRAWING = { w: COMPOSE_W, h: COMPOSE_LINE_H, data: encodeBitmap(createBitmap(COMPOSE_W, COMPOSE_LINE_H)) };
const PING = '{"t":"ping"}';
const PONG = '{"t":"pong"}';

type Connecting = { state: "connecting"; cohort: string; cohortKnown: boolean; deadline: number; hostname: string };
type Joined = { state: "joined"; cohort: string; lease: Lease; member: Member; room: Room; renewedAt: number };
type Peer = Connecting | Joined;
type Connection = { ws: WebSocket; peer: Joined };

function send(ws: WebSocket, frame: unknown) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(frame));
}

function disconnect(ws: WebSocket, code: string) {
  if (ws.readyState !== WebSocket.OPEN) return;
  send(ws, { t: "snapshot", drawings: [] });
  send(ws, { t: "error", code });
  ws.close(code === "unavailable" ? 1013 : 1008, code);
}

function attachment(ws: WebSocket) {
  return ws.deserializeAttachment() as Peer | undefined;
}

async function readJson(request: Request, limit: number): Promise<unknown> {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const buffer = new Uint8Array(limit);
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(buffer.subarray(0, size)));
      if (size + value.byteLength > limit) return null;
      buffer.set(value, size);
      size += value.byteLength;
    }
  } catch {
    return null;
  } finally {
    await reader.cancel().catch(() => {});
  }
}

async function emptyBody(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) return true;
  try {
    return (await reader.read()).done === true;
  } catch {
    return false;
  } finally {
    await reader.cancel().catch(() => {});
  }
}

function json(value: unknown, status = 200) {
  return Response.json(value, { status, headers: { "Cache-Control": "no-store" } });
}

export class PublicRooms extends DurableObject<PublicBindings> {
  private readonly services = publicServices(this.env);
  private readonly pending = new Set<WebSocket>();
  private readonly budgets = new Map<WebSocket, { frames: number; at: number }>();
  private enabled = false;
  private generation = 0;
  private revision?: number;
  private checkAt = 0;
  private closedWhileEditing = false;
  private discovery?: ReturnType<typeof this.readDiscovery>;
  private discoveryUntil = 0;
  private work = Promise.resolve<unknown>(null);

  constructor(ctx: DurableObjectState, env: PublicBindings) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));
    void ctx.blockConcurrencyWhile(async () => {
      const values = await ctx.storage.get<number | boolean>(["enabled", "revision"]);
      this.enabled = values.get("enabled") === true;
      const revision = values.get("revision");
      if (typeof revision === "number") this.revision = revision;
    });
  }

  private run<T>(task: () => Promise<T>): Promise<T> {
    const next = this.work.then(task);
    this.work = next.catch(() => {});
    return next;
  }

  private get backend() {
    if (!this.services) throw new RelayError("unavailable");
    return this.services;
  }

  private get open() {
    return this.enabled && !this.closedWhileEditing && this.env.DUALSCREEN_PUBLIC_RELAY === "true" && this.services?.ready;
  }

  private readDiscovery() {
    return this.backend.call("discover", {}).catch(() => undefined);
  }

  private async discover() {
    if (!this.open) return undefined;
    if (Date.now() >= this.discoveryUntil) {
      this.discoveryUntil = Date.now() + 5_000;
      this.discovery = this.readDiscovery();
    }
    const result = await this.discovery;
    if (!this.open || !result?.rooms.length) return undefined;
    return { ...result, siteKey: this.backend.siteKey };
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    switch (url.pathname) {
      case "/api/public-rooms": {
        const discovery = await this.discover();
        return discovery ? json(discovery) : json({ rooms: [] }, 404);
      }
      case "/api/public-rooms/operator": {
        if (!this.services?.operator(request)) return json({ error: "not found" }, 404);
        const body = await readJson(request, 128);
        if (!isObject(body) || typeof body.enabled !== "boolean") return json({ error: "bad_request" }, 400);
        return this.setEnabled(body.enabled);
      }
      case "/api/public-rooms/delete": {
        const credential = bearer(request);
        if (!credential) return json({ outcome: "invalid_credential" }, 401);
        if (!await emptyBody(request)) return json({ outcome: "unconfirmed" }, 400);
        return this.run(async () => {
          try {
            const { guestId } = await this.backend.call("erase", { credential });
            for (const { ws, peer } of this.connections()) {
              if (peer.lease.credential === credential) disconnect(ws, "deleted_guest");
              else if (guestId) send(ws, { t: "forget_guest_preference", guestId });
            }
            if (guestId) await this.reconcile();
            return json({ outcome: guestId ? "deleted" : "absent" });
          } catch {
            return json({ outcome: "unconfirmed" }, 503);
          }
        });
      }
      case "/api/public-rooms/appeal": {
        const credential = bearer(request);
        if (!credential) return json({ error: "invalid_credential" }, 401);
        const body = await readJson(request, 4096);
        if (!isObject(body) || typeof body.message !== "string" || !body.message.trim() || body.message.length > 500 ||
            typeof body.requestId !== "string" || !REQUEST_ID.test(body.requestId)) return json({ error: "bad_request" }, 400);
        try {
          await this.backend.call("appeal", { credential, message: body.message.trim(), requestId: body.requestId });
          return json({ outcome: "submitted" });
        } catch (error) {
          const code = publicError(error);
          return json({ error: code }, code === "rate_limited" ? 429 : code === "unavailable" ? 503 : 400);
        }
      }
      case "/ws/public":
        return this.upgrade(request, url);
      default:
        return json({ error: "not found" }, 404);
    }
  }

  private async setEnabled(enabled: boolean) {
    if (!enabled) {
      this.generation++;
      this.enabled = false;
      this.closedWhileEditing = true;
      this.discoveryUntil = 0;
      for (const ws of this.ctx.getWebSockets()) disconnect(ws, "public_closed");
      await this.ctx.storage.put("enabled", false);
      this.closedWhileEditing = false;
      return json({ enabled: false });
    }
    const generation = this.generation;
    const discovery = await this.readDiscovery();
    if (generation !== this.generation || this.closedWhileEditing || !this.backend.ready || !discovery?.rooms.length ||
        this.env.DUALSCREEN_PUBLIC_RELAY !== "true" ||
        !this.backend.local && (!this.env.PUBLIC_MODERATION_EMAIL || !this.env.OPERATOR_ALERT_EMAIL?.trim())) {
      return json({ error: "unavailable" }, 503);
    }
    await this.ctx.storage.put("enabled", true);
    if (generation !== this.generation) return json({ error: "public_closed" }, 409);
    this.enabled = true;
    this.discoveryUntil = 0;
    return json({ enabled: true });
  }

  private async upgrade(request: Request, url: URL) {
    if (!this.open) return json({ error: "not found" }, 404);
    const bucket = publicNetwork(request);
    const cohort = hex(await this.backend.hash("source\0" + bucket));
    const sockets = this.ctx.getWebSockets();
    if (!this.open) return json({ error: "not found" }, 404);
    if (sockets.length >= MAX_PEERS || this.ctx.getWebSockets(cohort).length >= MAX_NETWORK_PEERS) {
      return json({ error: "rate_limited" }, 429);
    }
    const pair = new WebSocketPair();
    const deadline = Date.now() + HELLO_MS;
    this.ctx.acceptWebSocket(pair[1], [cohort]);
    pair[1].serializeAttachment({ state: "connecting", cohort, cohortKnown: bucket !== "unknown", deadline, hostname: url.hostname } satisfies Connecting);
    await this.schedule(deadline);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  private connections(room?: Room): Connection[] {
    const connections: Connection[] = [];
    for (const ws of this.ctx.getWebSockets()) {
      const peer = attachment(ws);
      if (peer?.state === "joined" && ws.readyState === WebSocket.OPEN && (!room || room === peer.room)) {
        connections.push({ ws, peer });
      }
    }
    return connections;
  }

  private presence(room: Room) {
    const connections = this.connections(room);
    const members = connections.map(({ peer }) => peer.member);
    for (const { ws } of connections) send(ws, { t: "presence", members });
  }

  private async admit(ws: WebSocket, peer: Connecting, input: string) {
    if (Date.now() > peer.deadline) throw new RelayError("admission_timeout");
    const hello = parseHello(input);
    if (!hello || !hello.ageConfirmed) throw new RelayError("rules_required");
    if (!publicNicknameAllowed(hello.nickname)) throw new RelayError("invalid_name");
    if (!hello.turnstileToken) throw new RelayError("turnstile_required");
    if (!await this.backend.verify(hello.turnstileToken, peer.hostname)) throw new RelayError("turnstile_failed");
    if (!this.open || ws.readyState !== WebSocket.OPEN) return;
    const { room, nickname, color, rulesVersion } = hello;
    const { cohort, cohortKnown } = peer;
    const credential = hello.credential ?? hex(crypto.getRandomValues(new Uint8Array(32)));
    const lease = { credential, lease: crypto.randomUUID() };
    let postAfter: number | undefined;
    if (!hello.credential) {
      await this.backend.call("enroll", { credential, cohort, cohortKnown });
      postAfter = Date.now() + 30_000;
    }
    const member = await this.backend.call("join", { ...lease, room, nickname, color, rulesVersion, cohort, cohortKnown });
    if (!this.open || ws.readyState !== WebSocket.OPEN) {
      await this.backend.call("leave", lease).catch(() => {});
      return;
    }
    ws.serializeAttachment({ state: "joined", member, room, cohort, lease, renewedAt: Date.now() } satisfies Joined);
    for (const prior of this.connections()) {
      if (prior.ws !== ws && prior.peer.member.guestId === member.guestId) {
        disconnect(prior.ws, "replaced");
        this.presence(prior.peer.room);
      }
    }
    const preferences = await this.backend.call("preferences", { credential });
    send(ws, { t: "welcome", member, room, ...lease, preferences, postAfter });
    send(ws, { t: "snapshot", drawings: [] });
    this.presence(room);
  }

  private async record(ws: WebSocket, peer: Joined, id: string, drawing: Drawing) {
    const bytes = (await this.backend.hash(`drawing\0${peer.room}\0${peer.member.guestId}\0${id}`)).subarray(0, 16);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const value = hex(bytes);
    const eventId = [value.slice(0, 8), value.slice(8, 12), value.slice(12, 16), value.slice(16, 20), value.slice(20)].join("-");
    const { drawingId, expiresAt, evictedId, author, audience, duplicate } = await this.backend.call("drawing", {
      ...peer.lease, eventId, drawing,
    });
    if (!this.open || ws.readyState !== WebSocket.OPEN) return;
    if (!duplicate) {
      const frame = JSON.stringify({ t: "drawing", drawingId, author, drawing, expiresAt });
      for (const recipient of this.connections(peer.room)) {
        if (evictedId) send(recipient.ws, { t: "remove", drawingIds: [evictedId] });
        if (audience.includes(recipient.peer.member.guestId)) recipient.ws.send(frame);
      }
    }
    send(ws, { t: "ack", id, drawingId });
  }

  private async frame(ws: WebSocket, peer: Joined, input: string) {
    const safety = parseSafetyFrame(input);
    if (safety?.t === "report") {
      const { targetGuestId, reason, drawingId, id } = safety;
      try {
        await this.backend.call("report", { ...peer.lease, targetGuestId, reason, drawingId });
        send(ws, { t: "report_ack", id });
        this.ctx.waitUntil(drainPublicAlerts(this.env).catch(() => console.error("Public moderation alert failed")));
        await this.reconcile();
      } catch (error) {
        send(ws, { t: "error", code: publicError(error), id });
      }
      return;
    }
    if (safety?.t === "preference") {
      const { id, targetGuestId, muted, blocked } = safety;
      const preference = { targetGuestId, muted, blocked };
      try {
        await this.backend.call("preference", { credential: peer.lease.credential, ...preference });
        send(ws, { t: "preference_ack", id, preference });
        await this.reconcile();
      } catch (error) {
        send(ws, { t: "error", code: publicError(error), id });
      }
      return;
    }

    const msg = parseClientMsg(input);
    if (msg?.t === "leave") {
      ws.close(1000, "left");
      return;
    }
    let id: string;
    let drawing: Drawing;
    if (msg?.t === "send" && msg.data.length <= 8192) {
      id = msg.id;
      drawing = { w: msg.w, h: msg.h, data: msg.data };
    } else {
      const text: unknown = input.length <= 2048 ? JSON.parse(input) : null;
      if (!isObject(text) || text.t !== "text" || typeof text.id !== "string" || !DRAWING_ID.test(text.id) ||
          typeof text.text !== "string") {
        send(ws, { t: "error", code: "bad_drawing" });
        return;
      }
      id = text.id;
      if (!publicTextAllowed(text.text)) {
        send(ws, { t: "error", code: "filtered_text", id });
        return;
      }
      drawing = { ...BLANK_DRAWING, text: text.text };
    }
    try {
      await this.record(ws, peer, id, drawing);
    } catch (error) {
      const code = publicError(error);
      if (["held", "muted", "posting_cooldown", "filtered_text", "rate_limited", "conflict", "drawing_removed", "bad_drawing"].includes(code)) {
        send(ws, { t: "error", code, id });
      } else {
        disconnect(ws, code);
      }
    }
  }

  async webSocketMessage(ws: WebSocket, input: string | ArrayBuffer) {
    if (typeof input !== "string" || input.length > 12_288) {
      disconnect(ws, "bad_request");
      return;
    }
    const now = Date.now();
    const budget = this.budgets.get(ws) ?? { frames: 10, at: now };
    budget.frames = Math.min(10, budget.frames + (now - budget.at) / 1_000);
    budget.at = now;
    this.budgets.set(ws, budget);
    if (budget.frames < 1) {
      disconnect(ws, "rate_limited");
      return;
    }
    budget.frames--;
    if (this.pending.has(ws)) {
      send(ws, { t: "error", code: "busy" });
      return;
    }
    this.pending.add(ws);
    try {
      await this.run(async () => {
        if (ws.readyState !== WebSocket.OPEN) return;
        if (!this.open) return disconnect(ws, "public_closed");
        const peer = attachment(ws);
        if (!peer) return disconnect(ws, "bad_request");
        if (peer.state === "connecting") await this.admit(ws, peer, input);
        else await this.frame(ws, peer, input);
      });
    } catch (error) {
      disconnect(ws, error instanceof SyntaxError ? "bad_request" : publicError(error));
    } finally {
      this.pending.delete(ws);
    }
  }

  async webSocketClose(ws: WebSocket) {
    this.budgets.delete(ws);
    const peer = attachment(ws);
    if (peer?.state !== "joined") return;
    this.presence(peer.room);
    await this.backend.call("leave", peer.lease).catch(() => {});
  }

  webSocketError(ws: WebSocket) {
    if (ws.readyState === WebSocket.OPEN) ws.close(1011, "socket error");
    return this.webSocketClose(ws);
  }

  private async reconcile() {
    try {
      const revision = await this.backend.call("visibility", {});
      if (!this.open || this.revision === revision) return;
      await Promise.all(this.connections().map(async ({ ws, peer }) => {
        try {
          const drawings = await this.backend.call("replay", peer.lease);
          send(ws, { t: "snapshot", drawings });
        } catch (error) {
          disconnect(ws, publicError(error));
        }
      }));
      this.revision = revision;
      await this.ctx.storage.put("revision", revision);
    } catch (error) {
      for (const ws of this.ctx.getWebSockets()) disconnect(ws, publicError(error));
    }
  }

  private nextCheck() {
    return Date.now() + CHECK_MS;
  }

  private async schedule(deadline: number) {
    const alarm = await this.ctx.storage.getAlarm();
    if (alarm === null || alarm > deadline) await this.ctx.storage.setAlarm(deadline);
  }

  alarm() {
    return this.run(async () => {
      const now = Date.now();
      if (!this.open) {
        for (const ws of this.ctx.getWebSockets()) disconnect(ws, "public_closed");
        return;
      }
      let next = this.nextCheck();
      for (const ws of this.ctx.getWebSockets()) {
        const peer = attachment(ws);
        if (peer?.state !== "connecting") continue;
        if (peer.deadline <= now) disconnect(ws, "admission_timeout");
        else next = Math.min(next, peer.deadline);
      }
      if (this.connections().length && now >= this.checkAt) {
        this.checkAt = next;
        const due = this.connections().filter(({ peer }) => now - peer.renewedAt >= HEARTBEAT_MS)
          .sort((a, b) => a.peer.renewedAt - b.peer.renewedAt).slice(0, 8);
        await Promise.all(due.map(async ({ ws, peer }) => {
          try {
            await this.backend.call("heartbeat", peer.lease);
            ws.serializeAttachment({ ...peer, renewedAt: Date.now() });
          } catch (error) {
            disconnect(ws, publicError(error));
          }
        }));
        await this.reconcile();
      }
      if (this.ctx.getWebSockets().some((ws) => ws.readyState === WebSocket.OPEN)) await this.schedule(next);
    });
  }
}
