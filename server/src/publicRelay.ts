import { createHmac, randomBytes, randomUUID } from "node:crypto";
import type { IncomingMessage } from "node:http";
import { WebSocketServer, type WebSocket } from "ws";
import { parseClientMsg, sanitizeNickname, validColor } from "@pictochat/shared";
import { clientNetworkBucket, type TrustProxy } from "./ip";

export const PUBLIC_WS_PATH = "/ws/public";
const SOCKET_LIMIT = 48;
const MAX_NETWORKS = 2048;
const MAX_NETWORK_SOCKETS = 6;
const MAX_ADMISSIONS = 8;
const CHECK_INTERVAL = 8_000;
const BACKEND_TIMEOUT = 2_500;
const MAX_BUFFERED = 1 << 20;
const HEX_SECRET = /^[a-f0-9]{64}$/;

type Room = "public:lobby" | "public:sketch";
type Member = { guestId: string; nickname: string; color: number };
type Drawing = { w: number; h: number; data: string };
type Preference = { targetGuestId: string; muted: boolean; blocked: boolean };
type Reason = "harassment" | "unsafe_content" | "personal_information" | "spam" | "other";
type SafetyFrame = (Preference & { t: "preference"; id: string }) |
  { t: "report"; id: string; targetGuestId: string; drawingId?: string; reason: Reason };
type Discovery = { rulesVersion: number; rooms: { id: Room; name: string }[] };
type Entry = { drawingId: string; author: Member; drawing: Drawing; expiresAt: number };
type Recorded = Omit<Entry, "drawing"> & { audience: string[]; duplicate: boolean; evictedId?: string };
type Lease = { credential: string; lease: string };
type Hello = { room: Room; nickname: string; color: number; rulesVersion: number; credential?: string };
type Peer = {
  ws: WebSocket;
  cohort: string;
  cohortKnown: boolean;
  member?: Member;
  lease?: Lease;
  room?: Room;
  busy: boolean;
  frames: number;
  lastFrame: number;
  lastPong: number;
  lastHeartbeat: number;
  known: Map<string, { expiresAt: number; authorId: string }>;
  preferences: Set<string>;
};
type Network = { connections: number; attempts: number; updatedAt: number };

interface Backend {
  erase: { args: { credential: string }; result: { guestId: string | null } };
  discover: { args: Record<string, never>; result: Discovery };
  preferences: { args: { credential: string }; result: Preference[] };
  preference: { args: { credential: string } & Preference; result: null };
  report: { args: Lease & Omit<Extract<SafetyFrame, { t: "report" }>, "t" | "id">; result: null };
  visibility: { args: Record<string, never>; result: number };
  enroll: { args: { credential: string; cohort: string; cohortKnown: boolean }; result: { guestId: string } };
  join: { args: Lease & Omit<Hello, "credential"> & { cohort: string; cohortKnown: boolean }; result: Member };
  leave: { args: Lease; result: null };
  heartbeat: { args: Lease; result: null };
  replay: { args: Lease; result: Entry[] };
  drawing: { args: Lease & { eventId: string; drawing: Drawing }; result: Recorded };
}

class RelayError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isId(value: unknown): value is string {
  return typeof value === "string" && /^[a-z0-9]{8,64}$/.test(value);
}

function isMember(value: unknown) {
  return isObject(value) && isId(value.guestId) && typeof value.nickname === "string" && validColor(value.color);
}

function isPreference(value: unknown): value is Preference {
  return isObject(value) && isId(value.targetGuestId) && typeof value.muted === "boolean" && typeof value.blocked === "boolean";
}

function isRoom(value: unknown): value is Room {
  return value === "public:lobby" || value === "public:sketch";
}

function isReason(value: unknown): value is Reason {
  return value === "harassment" || value === "unsafe_content" || value === "personal_information" || value === "spam" || value === "other";
}

function validResponse(operation: keyof Backend, result: unknown): boolean {
  switch (operation) {
    case "erase": return isObject(result) && (result.guestId === null || isId(result.guestId));
    case "discover": return isObject(result) && Number.isInteger(result.rulesVersion) &&
      Array.isArray(result.rooms) && result.rooms.length <= 2 && result.rooms.every((entry) =>
        isObject(entry) && isRoom(entry.id) && typeof entry.name === "string");
    case "preferences": return Array.isArray(result) && result.length <= 100 && result.every(isPreference);
    case "preference":
    case "report": return result === null;
    case "visibility": return Number.isSafeInteger(result);
    case "enroll": return isObject(result) && isId(result.guestId);
    case "join": return isMember(result);
    case "leave":
    case "heartbeat": return result === null;
    case "drawing":
      return isObject(result) && isId(result.drawingId) && isMember(result.author) && Number.isFinite(result.expiresAt) &&
        typeof result.duplicate === "boolean" && Array.isArray(result.audience) && result.audience.length <= 16 &&
        result.audience.every(isId) && (result.evictedId === undefined || isId(result.evictedId));
    case "replay":
      return Array.isArray(result) && result.length <= 64 && result.every((entry) =>
        isObject(entry) && isId(entry.drawingId) && isMember(entry.author) && Number.isFinite(entry.expiresAt) &&
        isObject(entry.drawing) && Number.isInteger(entry.drawing.w) && Number.isInteger(entry.drawing.h) &&
        typeof entry.drawing.data === "string" && entry.drawing.data.length <= 8192);
  }
}

function parseHello(input: string): Hello | null {
  if (input.length > 1024) return null;
  let frame: Record<string, unknown>;
  try {
    frame = JSON.parse(input);
  } catch {
    return null;
  }
  if (!frame || frame.t !== "hello" || frame.v !== 1) return null;
  if (!isRoom(frame.room)) return null;
  const nickname = sanitizeNickname(frame.nickname);
  if (!nickname || !validColor(frame.color) || typeof frame.rulesVersion !== "number" ||
      !Number.isSafeInteger(frame.rulesVersion) || frame.rulesVersion < 1 || frame.rulesVersion > 1000) return null;
  if (frame.credential !== undefined && (typeof frame.credential !== "string" || !HEX_SECRET.test(frame.credential))) return null;
  return { room: frame.room, nickname, color: frame.color, rulesVersion: frame.rulesVersion, credential: frame.credential };
}

function parseSafetyFrame(input: string): SafetyFrame | null {
  if (input.length > 512) return null;
  try {
    const frame: unknown = JSON.parse(input);
    if (!isObject(frame) || typeof frame.id !== "string" || !/^[a-zA-Z0-9_-]{6,40}$/.test(frame.id)) return null;
    const { id } = frame;
    if (frame.t === "preference" && isPreference(frame)) {
      return { t: "preference", id, targetGuestId: frame.targetGuestId, muted: frame.muted, blocked: frame.blocked };
    }
    if (frame.t === "report" && isId(frame.targetGuestId) && isReason(frame.reason) &&
        (frame.drawingId === undefined || isId(frame.drawingId))) {
      return { t: frame.t, id, targetGuestId: frame.targetGuestId, reason: frame.reason, drawingId: frame.drawingId };
    }
  } catch {
    return null;
  }
  return null;
}

function send(peer: Peer, frame: unknown) {
  const { ws } = peer;
  if (ws.readyState !== ws.OPEN) return;
  if (ws.bufferedAmount > MAX_BUFFERED) ws.terminate();
  else ws.send(JSON.stringify(frame));
}

function toError(error: unknown) {
  return error instanceof RelayError ? error.code : "unavailable";
}

class RoomQueue {
  private work: Promise<unknown> = Promise.resolve();

  run<T>(task: () => Promise<T>) {
    const result = this.work.then(task);
    this.work = result.catch(() => {});
    return result;
  }
}

export class PublicRelay {
  readonly wss = new WebSocketServer({ noServer: true, maxPayload: 12_288, perMessageDeflate: false });
  private readonly peers = new Set<Peer>();
  private readonly members = new Map<string, Peer>();
  private readonly networks = new Map<string, Network>();
  private readonly admitting = new Set<string>();
  private readonly recentErasures = new Map<string, number[]>();
  private erasing = 0;
  private readonly queues: Record<Room, RoomQueue> = {
    "public:lobby": new RoomQueue(),
    "public:sketch": new RoomQueue(),
  };
  private revision: number | undefined;
  private discovery?: { until: number; result: Promise<Discovery | undefined> };
  private checking = false;
  private stopped = false;
  private readonly timer: ReturnType<typeof setInterval>;

  constructor(
    private readonly site: URL,
    private readonly secret: string,
    private readonly cohortKey: string,
    private readonly trustProxy: TrustProxy,
    readonly enabled: boolean,
  ) {
    this.wss.on("connection", (ws, req) => this.connect(ws, req));
    this.timer = setInterval(() => this.maintain(), CHECK_INTERVAL).unref();
  }

  close() {
    this.stopped = true;
    clearInterval(this.timer);
    for (const peer of this.peers) peer.ws.close(1012, "restarting");
    this.wss.close();
  }

  canUpgrade() {
    return !this.stopped && this.wss.clients.size < SOCKET_LIMIT;
  }

  discover() {
    if (!this.enabled) return;
    if (!this.discovery || this.discovery.until <= Date.now()) {
      this.discovery = { until: Date.now() + 5_000, result: this.call("discover", {}).catch(() => undefined) };
    }
    return this.discovery.result;
  }

  async eraseGuest(req: IncomingMessage) {
    const token = req.headers.authorization;
    const credential = token?.startsWith("Bearer ") ? token.slice(7) : "";
    if (!HEX_SECRET.test(credential)) return { status: 401, outcome: "invalid_credential" } as const;

    const { cohort } = this.network(req);
    const now = Date.now();
    const attempts = (this.recentErasures.get(cohort) ?? []).filter((time) => now - time < 60_000);
    if (this.erasing >= MAX_ADMISSIONS || attempts.length >= 6 ||
        (!this.recentErasures.has(cohort) && this.recentErasures.size >= MAX_NETWORKS)) {
      return { status: 429, outcome: "rate_limited" } as const;
    }
    this.recentErasures.set(cohort, [...attempts, now]);
    this.erasing++;
    // A slow drawing reply or replay snapshot cannot fan out after erasure finishes.
    try {
      return await this.queues["public:lobby"].run(() => this.queues["public:sketch"].run(async () => {
        const { guestId } = await this.call("erase", { credential });
        const active = [...this.members.values()].find((peer) => peer.lease?.credential === credential);
        const erased = guestId ?? active?.member?.guestId;
        if (erased) this.removeGuest(erased);
        return { status: 200, outcome: guestId ? "deleted" : "absent" } as const;
      }));
    } catch {
      return { status: 503, outcome: "unconfirmed" } as const;
    } finally {
      this.erasing--;
    }
  }

  private removeGuest(guestId: string) {
    const erased = this.members.get(guestId);
    this.members.delete(guestId);
    if (erased) this.disconnect(erased, "deleted_guest");
    for (const peer of this.members.values()) {
      const drawings = [...peer.known].flatMap(([id, entry]) => entry.authorId === guestId ? [id] : []);
      this.remove(peer, drawings);
      if (peer.preferences.delete(guestId)) send(peer, { t: "forget_guest_preference", guestId });
    }
    if (erased?.room) this.presence(erased.room);
  }

  private async call<T extends keyof Backend>(operation: T, input: Backend[T]["args"]): Promise<Backend[T]["result"]> {
    try {
      const response = await fetch(new URL(`/public-relay/${operation}`, this.site), {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${this.secret}` },
        body: JSON.stringify(input),
        signal: AbortSignal.timeout(BACKEND_TIMEOUT),
        redirect: "error",
      });
      const result = await response.json();
      if (!response.ok) {
        const code = isObject(result) ? result.error : undefined;
        throw new RelayError(typeof code === "string" && /^[a-z_]{1,40}$/.test(code) && code !== "unauthorized" ? code : "unavailable");
      }
      if (!validResponse(operation, result)) throw new RelayError("unavailable");
      return result as Backend[T]["result"];
    } catch (error) {
      if (error instanceof RelayError) throw error;
      throw new RelayError("unavailable");
    }
  }

  private network(req: IncomingMessage) {
    const { bucket, known } = clientNetworkBucket(req, this.trustProxy);
    const cohort = createHmac("sha256", this.cohortKey).update("source\0").update(bucket).digest("hex");
    return { cohort, cohortKnown: known };
  }

  private eventId(room: Room, guestId: string, id: string) {
    // Server-derived id stays stable across a reconnect with the same guest and drawing id.
    const bytes = createHmac("sha256", this.cohortKey).update(`drawing\0${room}\0${guestId}\0${id}`).digest().subarray(0, 16);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = bytes.toString("hex");
    return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
  }

  private connect(ws: WebSocket, req: IncomingMessage) {
    ws.on("error", () => {});
    const { cohort, cohortKnown } = this.network(req);
    if (this.stopped || this.peers.size >= SOCKET_LIMIT ||
        (!this.networks.has(cohort) && this.networks.size >= MAX_NETWORKS)) {
      ws.close(1013, "server busy");
      return;
    }
    const now = Date.now();
    const network = this.networks.get(cohort) ?? { connections: 0, attempts: 12, updatedAt: now };
    network.attempts = Math.min(12, network.attempts + (now - network.updatedAt) / 5_000);
    network.updatedAt = now;
    if (network.connections >= MAX_NETWORK_SOCKETS || network.attempts < 1) {
      ws.close(1008, "too many connections");
      return;
    }
    network.attempts -= 1;
    network.connections++;
    this.networks.set(cohort, network);
    const peer: Peer = {
      ws, cohort, cohortKnown, busy: false, frames: 10, lastFrame: now, lastPong: now, lastHeartbeat: now,
      known: new Map(), preferences: new Set(),
    };
    this.peers.add(peer);
    const deadline = setTimeout(() => {
      if (!peer.member) this.disconnect(peer, "admission_timeout");
    }, 8_000).unref();
    ws.on("pong", () => { peer.lastPong = Date.now(); });
    ws.on("message", (raw, binary) => {
      const now = Date.now();
      peer.frames = Math.min(10, peer.frames + (now - peer.lastFrame) / 1_000);
      peer.lastFrame = now;
      if (binary || peer.frames < 1) {
        this.disconnect(peer, "rate_limited");
        return;
      }
      peer.frames -= 1;
      this.frame(peer, raw.toString());
    });
    ws.on("close", () => {
      clearTimeout(deadline);
      network.connections--;
      this.peers.delete(peer);
      if (peer.member && this.members.get(peer.member.guestId) === peer) {
        this.members.delete(peer.member.guestId);
        if (peer.room) this.presence(peer.room);
      }
      if (peer.lease) void this.call("leave", peer.lease).catch(() => {});
    });
  }

  private disconnect(peer: Peer, code: string) {
    if (peer.known.size) {
      send(peer, { t: "snapshot", drawings: [] });
      peer.known.clear();
    }
    send(peer, { t: "error", code });
    peer.ws.close(code === "unavailable" ? 1013 : 1008, code);
  }

  private frame(peer: Peer, input: string) {
    if (peer.busy) {
      send(peer, { t: "error", code: "busy" });
      return;
    }
    if (!peer.member) {
      const hello = parseHello(input);
      if (!hello) {
        this.disconnect(peer, "bad_request");
        return;
      }
      peer.busy = true;
      void this.admit(peer, hello).catch((error) => this.disconnect(peer, toError(error))).finally(() => {
        peer.busy = false;
      });
      return;
    }
    const msg = parseClientMsg(input);
    if (msg?.t === "leave") {
      peer.ws.close(1000, "left");
      return;
    }
    const safety = msg ? null : parseSafetyFrame(input);
    if (safety) {
      peer.busy = true;
      void this.queues[peer.room!].run(() => this.safety(peer, safety)).catch((error) => {
        send(peer, { t: "error", code: toError(error), id: safety.id });
      }).finally(() => { peer.busy = false; });
      return;
    }
    if (msg?.t !== "send" || msg.data.length > 8192) {
      send(peer, { t: "error", code: "bad_drawing" });
      return;
    }
    const { id, w, h, data } = msg;
    const room = peer.room!;
    peer.busy = true;
    void this.queues[room].run(() => this.drawing(peer, room, id, { w, h, data })).catch((error) => {
      const code = toError(error);
      if (["held", "rate_limited", "conflict", "drawing_removed", "expired", "bad_drawing"].includes(code)) {
        send(peer, { t: "error", code, id });
      } else if (code === "unavailable") {
        this.failRoom(room, code);
      } else {
        this.disconnect(peer, code);
      }
    }).finally(() => { peer.busy = false; });
  }

  private async admit(peer: Peer, hello: Hello) {
    const credential = hello.credential ?? randomBytes(32).toString("hex");
    if (this.admitting.size >= MAX_ADMISSIONS || this.admitting.has(credential)) throw new RelayError("busy");
    this.admitting.add(credential);
    const lease = { credential, lease: randomUUID() };
    const { room, nickname, color, rulesVersion } = hello;
    try {
      if (!hello.credential) await this.call("enroll", { credential, cohort: peer.cohort, cohortKnown: peer.cohortKnown });
      await this.queues[room].run(async () => {
        if (peer.ws.readyState !== peer.ws.OPEN) return;
        const member = await this.call("join", {
          ...lease, room, nickname, color, rulesVersion, cohort: peer.cohort, cohortKnown: peer.cohortKnown,
        });
        peer.lease = lease;
        if (peer.ws.readyState !== peer.ws.OPEN) {
          await this.call("leave", lease).catch(() => {});
          return;
        }
        const prior = this.members.get(member.guestId);
        if (prior) this.disconnect(prior, "replaced");
        peer.room = room;
        const [entries, preferences] = await Promise.all([
          this.call("replay", lease), this.call("preferences", { credential }),
        ]);
        if (peer.ws.readyState !== peer.ws.OPEN) return;
        peer.member = member;
        peer.preferences = new Set(preferences.map(({ targetGuestId }) => targetGuestId));
        this.members.set(member.guestId, peer);
        send(peer, { t: "welcome", member, room, ...lease, preferences });
        this.snapshot(peer, entries);
        this.presence(room);
      });
    } finally {
      this.admitting.delete(credential);
    }
  }

  private presence(room: Room) {
    const active = [...this.members.values()].filter(({ room: joined, ws }) => joined === room && ws.readyState === ws.OPEN);
    const members = active.map(({ member }) => member!);
    for (const peer of active) send(peer, { t: "presence", members });
  }

  private async safety(peer: Peer, frame: SafetyFrame) {
    if (!peer.lease || peer.ws.readyState !== peer.ws.OPEN) return;
    const { id, targetGuestId } = frame;
    if (frame.t === "report") {
      await this.call("report", { ...peer.lease, targetGuestId, reason: frame.reason, drawingId: frame.drawingId });
      send(peer, { t: "report_ack", id });
    } else {
      const preference = { targetGuestId, muted: frame.muted, blocked: frame.blocked };
      await this.call("preference", { credential: peer.lease.credential, ...preference });
      if (preference.muted || preference.blocked) peer.preferences.add(targetGuestId);
      else peer.preferences.delete(targetGuestId);
      send(peer, { t: "preference_ack", id, preference });
    }
  }

  private snapshot(peer: Peer, entries: Entry[]) {
    peer.known = new Map(entries.map(({ drawingId, expiresAt, author }) => [drawingId, { expiresAt, authorId: author.guestId }]));
    send(peer, { t: "snapshot", drawings: entries });
  }

  private remove(peer: Peer, ids: string[]) {
    const removed = ids.filter((id) => peer.known.delete(id));
    if (removed.length) send(peer, { t: "remove", drawingIds: removed });
  }

  private async drawing(peer: Peer, room: Room, id: string, drawing: Drawing) {
    if (peer.ws.readyState !== peer.ws.OPEN || !peer.lease || !peer.member) return;
    const eventId = this.eventId(room, peer.member.guestId, id);
    const result = await this.call("drawing", { ...peer.lease, eventId, drawing });
    const { drawingId, expiresAt, evictedId, author, audience, duplicate } = result;
    if (!duplicate) {
      for (const recipient of this.members.values()) {
        if (recipient.room !== room) continue;
        if (evictedId) this.remove(recipient, [evictedId]);
        if (audience.includes(recipient.member!.guestId)) {
          recipient.known.set(drawingId, { expiresAt, authorId: author.guestId });
          send(recipient, { t: "drawing", drawingId, author, drawing, expiresAt });
        }
      }
    }
    send(peer, { t: "ack", id, drawingId });
  }

  private failRoom(room: Room, code: string) {
    for (const peer of this.members.values()) {
      if (peer.room === room) this.disconnect(peer, code);
    }
  }

  private maintain() {
    const now = Date.now();
    for (const [key, attempts] of this.recentErasures) {
      if (now - attempts[attempts.length - 1] >= 60_000) this.recentErasures.delete(key);
    }
    for (const [key, network] of this.networks) {
      if (!network.connections && now - network.updatedAt > 60_000) this.networks.delete(key);
    }
    for (const peer of this.peers) {
      if (now - peer.lastPong > 30_000) {
        peer.ws.terminate();
        continue;
      }
      if (peer.ws.readyState !== peer.ws.OPEN) continue;
      peer.ws.ping();
      this.remove(peer, [...peer.known].filter(([, { expiresAt }]) => expiresAt <= now).map(([id]) => id));
      if (peer.member && peer.lease && now - peer.lastHeartbeat > 40_000) {
        peer.lastHeartbeat = now;
        void this.call("heartbeat", peer.lease).catch((error) => this.disconnect(peer, toError(error)));
      }
    }
    if (!this.checking && this.members.size) void this.reconcile();
  }

  private async reconcile() {
    this.checking = true;
    try {
      const revision = await this.call("visibility", {});
      if (!Number.isSafeInteger(revision)) throw new RelayError("unavailable");
      if (this.revision === revision) return;
      this.revision = revision;
      await Promise.all((Object.keys(this.queues) as Room[]).map((room) =>
        this.queues[room].run(async () => {
          const peers = [...this.members.values()].filter((peer) => peer.room === room && peer.lease);
          await Promise.all(peers.map(async (peer) => {
            try {
              const drawings = await this.call("replay", peer.lease!);
              this.snapshot(peer, drawings);
            } catch (error) {
              this.disconnect(peer, toError(error));
            }
          }));
        }),
      ));
    } catch (error) {
      this.revision = undefined;
      for (const peer of this.members.values()) this.disconnect(peer, toError(error));
    } finally {
      this.checking = false;
    }
  }
}

export function configurePublicRelay(env: NodeJS.ProcessEnv, trustProxy: TrustProxy) {
  const enabled = env.PICTOCHAT_PUBLIC_RELAY === "true";
  if (!enabled && !env.PICTOCHAT_RELAY_SECRET) return null;
  const secret = env.PICTOCHAT_RELAY_SECRET;
  const cohortKey = env.PICTOCHAT_COHORT_KEY;
  try {
    const site = new URL(env.CONVEX_SITE_URL ?? "");
    const local = site.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(site.hostname);
    if ((site.protocol === "https:" || local) && site.pathname === "/" && !site.username && !site.password &&
        !site.search && !site.hash && secret && cohortKey && secret !== cohortKey &&
        HEX_SECRET.test(secret) && HEX_SECRET.test(cohortKey)) {
      return new PublicRelay(site, secret, cohortKey, trustProxy, enabled);
    }
  } catch {
    // Keep the independent private relay available when public configuration is incomplete.
  }
  console.error("Public PictoChat relay disabled because its server configuration is invalid");
  return null;
}
