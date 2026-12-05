import { uuid } from "../../util/uuid";
import { RELAY_DEVICE_KEY } from "../../device/keys";
import type { PrivateSafety } from "./privateSafety";
import {
  PROTOCOL_VERSION,
  RATE_LIMIT_MESSAGES,
  RATE_LIMIT_WINDOW_MS,
  ROOM_COUNT,
  sanitizeProfileMessage,
  type ChatMessage,
  type ClientMsg,
  type Member,
  type ServerMsg,
} from "@dualscreen/shared";

export type NetStatus = "connecting" | "online" | "offline";

export type NetEvent =
  | { t: "status"; status: NetStatus }
  | { t: "counts"; counts: number[] }
  | { t: "joined"; room: number; members: Member[]; birthday?: boolean }
  | { t: "full"; room: number }
  | { t: "left"; room: number }
  | { t: "member_join"; member: Member; birthday?: boolean }
  | { t: "member_leave"; member: Member }
  | { t: "member_update"; member: Member }
  | { t: "message"; msg: ChatMessage }
  | { t: "mute"; id: string; muted: boolean }
  | { t: "private_safety"; warning?: string }
  | { t: "reported"; member: string }
  | { t: "error"; code: string; message: string; id?: string };

let deviceTag: string | undefined;

function relayDeviceTag() {
  if (deviceTag) return deviceTag;
  deviceTag = uuid().replaceAll("-", "");
  try {
    const existing = localStorage.getItem(RELAY_DEVICE_KEY);
    if (existing && /^[a-f0-9]{32}$/.test(existing)) deviceTag = existing;
    else localStorage.setItem(RELAY_DEVICE_KEY, deviceTag);
  } catch {
    // Optional storage can be blocked. The router also limits the source network.
  }
  return deviceTag;
}

export function wsUrl(session: string) {
  const override = import.meta.env.VITE_WS_URL as string | undefined;
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  const url = new URL(override || `${proto}//${location.host}/ws`);
  url.searchParams.set("room", session);
  url.searchParams.set("device", relayDeviceTag());
  return url.href;
}

/** Client keepalive: ping this often while online... */
const PING_EVERY_MS = 15_000;
/** ...and treat the socket as dead if nothing arrives this long after a ping. */
const PONG_TIMEOUT_MS = 6_000;
/** Faster liveness probe after the tab returns to the foreground / network returns. */
const WAKE_TIMEOUT_MS = 3_000;
/** Some browsers leave a socket connecting without ever dispatching an error. */
const CONNECT_TIMEOUT_MS = 5_000;
const BACKOFF_BASE_MS = 400;
const BACKOFF_MAX_MS = 10_000;
const SEEN_IDS_MAX = 512;
const MUTE_MAX = 200;
const ACK_TIMEOUT_MS = 10_000;

type Drawing = Extract<ClientMsg, { t: "send" }>;

/** Server close codes (see shared/relay/hub.ts CLOSE). */
const CLOSE_REPLACED = 4000;

const store = {
  get(k: string): string | null {
    try {
      return sessionStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k: string, v: string | null) {
    try {
      if (v === null) sessionStorage.removeItem(k);
      else sessionStorage.setItem(k, v);
    } catch {}
  },
};

/**
 * Reconnecting PictureChat connection. Survives network drops by resuming its
 * server seat (same member id, same room) and replaying missed messages.
 * Messages are only shown when echoed back by the server, so every client
 * sees one canonical order.
 *
 * Liveness: the browser may keep a dead TCP connection "open" for minutes
 * (mobile backgrounding, Wi-Fi handover). We ping every 15 s and on every
 * `online`/`visibilitychange`, and recycle the socket if no reply arrives.
 */
export class ChatNet {
  status: NetStatus = "connecting";
  counts: number[] = new Array(ROOM_COUNT).fill(0);
  me: Member | null = null;
  room: number | null = null;
  members: Member[] = [];

  private ws: WebSocket | null = null;
  private resume: string | null = null;
  private lastSeq = 0;
  private seenIds = new Set<string>();
  private pending = new Map<string, { room: number; drawing: Drawing }>();
  private inFlight: string | null = null;
  private sendTimer: ReturnType<typeof setTimeout> | null = null;
  private sendTimes: number[] = [];
  private retrySendAt = 0;
  private wantRoom: number | null = null;
  private serverRoom: number | null = null;
  private joining: number | null = null;
  private roomReady = false;
  private retry = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private connectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private deadTimer: ReturnType<typeof setTimeout> | null = null;
  private pingN = 0;
  private fixedKeepalive = false;
  private closed = false;
  private handlers = new Set<(e: NetEvent) => void>();
  private muted: Set<string>;
  privateSafety: PrivateSafety | null = null;
  private unlisten: (() => void) | null = null;

  constructor(
    readonly session: string,
    private profile: () => Omit<Member, "id">,
    private isBirthday?: () => boolean,
    private loadSafety?: () => Promise<PrivateSafety | null>,
  ) {
    this.resume = store.get(`pc:resume:${session}`);
    this.muted = new Set(this.loadMuted());
    this.listen();
    this.open();
  }

  on(fn: (e: NetEvent) => void) {
    this.handlers.add(fn);
    return () => this.handlers.delete(fn);
  }

  private emit(e: NetEvent) {
    for (const h of this.handlers) h(e);
  }

  private setStatus(s: NetStatus) {
    if (this.status === s) return;
    this.status = s;
    this.emit({ t: "status", status: s });
  }

  // ---- connection lifecycle ------------------------------------------------

  private listen() {
    if (typeof window === "undefined") return;
    const wake = () => {
      if (this.closed) return;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      if (this.ws?.readyState === WebSocket.OPEN) this.probe(WAKE_TIMEOUT_MS);
      else this.reconnectNow();
    };
    const offline = () => {
      // Don't wait for TCP to notice; a probe fails fast and we retry on `online`.
      if (this.ws?.readyState === WebSocket.OPEN) this.probe(WAKE_TIMEOUT_MS);
    };
    window.addEventListener("online", wake);
    window.addEventListener("offline", offline);
    window.addEventListener("pageshow", wake);
    document.addEventListener("visibilitychange", wake);
    this.unlisten = () => {
      window.removeEventListener("online", wake);
      window.removeEventListener("offline", offline);
      window.removeEventListener("pageshow", wake);
      document.removeEventListener("visibilitychange", wake);
    };
  }

  /** Skip any pending backoff and connect immediately (if not already connecting). */
  private reconnectNow() {
    if (this.closed || this.ws) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.retry = 0;
    this.open();
  }

  private open() {
    if (this.closed) return;
    this.timer = null;
    this.setStatus("connecting");
    let ws: WebSocket;
    try {
      ws = new WebSocket(wsUrl(this.session));
    } catch {
      this.setStatus("offline");
      this.scheduleReconnect();
      return;
    }
    this.ws = ws;
    this.fixedKeepalive = false;
    this.connectTimer = setTimeout(() => {
      if (this.ws === ws) this.lost();
    }, CONNECT_TIMEOUT_MS);
    const hello = () => {
      if (this.ws !== ws) return;
      const p = this.publicProfile();
      this.raw({ t: "hello", v: PROTOCOL_VERSION, session: this.session, ...p, resume: this.resume ?? undefined,
        privateSafety: this.privateSafety?.hello() });
      this.startPings();
    };
    ws.onopen = () => {
      if (!this.loadSafety || this.privateSafety) return hello();
      void this.loadSafety().then((safety) => {
        if (this.ws !== ws) return;
        this.privateSafety = safety;
        safety?.observe((warning) => this.emit({ t: "private_safety", warning }));
        hello();
      }, () => {
        if (this.ws === ws) this.lost();
      });
    };
    ws.onmessage = (ev) => {
      if (this.ws !== ws) return;
      this.alive();
      let m: ServerMsg;
      try {
        m = JSON.parse(ev.data);
      } catch {
        return;
      }
      if (!m || typeof m !== "object") return;
      this.onServer(m);
    };
    ws.onclose = (ev) => {
      if (this.ws !== ws) return;
      if (ev.code === CLOSE_REPLACED) {
        // Another tab/connection took over our seat (e.g. a duplicated tab that
        // copied sessionStorage). Don't fight over it: come back as a new member.
        this.dropResume();
      }
      this.lost();
    };
  }

  /** The current socket is gone (closed or presumed dead): clean up and back off. */
  private lost() {
    const ws = this.ws;
    this.ws = null;
    this.clearConnectTimer();
    this.stopPings();
    this.roomReady = false;
    this.joining = null;
    this.inFlight = null;
    this.clearSendTimer();
    if (ws) {
      ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null;
      try {
        ws.close();
      } catch {}
    }
    this.setStatus("offline");
    this.scheduleReconnect();
  }

  private scheduleReconnect() {
    if (this.closed || this.timer) return;
    // Exponential backoff with jitter (0.5x..1x of the capped step), so a
    // server restart doesn't get every client back in the same millisecond.
    const step = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** Math.min(this.retry++, 8));
    const delay = step * (0.5 + Math.random() * 0.5);
    this.timer = setTimeout(() => this.open(), delay);
  }

  private startPings() {
    this.stopPings();
    this.pingTimer = setInterval(() => this.probe(PONG_TIMEOUT_MS), PING_EVERY_MS);
  }

  private clearConnectTimer() {
    if (this.connectTimer !== null) clearTimeout(this.connectTimer);
    this.connectTimer = null;
  }

  private stopPings() {
    if (this.pingTimer) clearInterval(this.pingTimer);
    if (this.deadTimer) clearTimeout(this.deadTimer);
    this.pingTimer = this.deadTimer = null;
  }

  /** Send a ping; if nothing at all comes back within `timeout`, recycle the socket. */
  private probe(timeout: number) {
    if (this.fixedKeepalive) {
      if (this.ws?.readyState !== WebSocket.OPEN) return;
      this.ws.send("pc-ping");
    } else if (!this.raw({ t: "ping", n: ++this.pingN })) return;
    if (this.deadTimer) return; // a probe is already outstanding
    this.deadTimer = setTimeout(() => {
      this.deadTimer = null;
      this.lost();
    }, timeout);
  }

  private alive() {
    if (this.deadTimer) clearTimeout(this.deadTimer);
    this.deadTimer = null;
  }

  private dropResume() {
    this.resume = null;
    store.set(`pc:resume:${this.session}`, null);
  }

  private raw(m: ClientMsg) {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(m));
      return true;
    }
    return false;
  }

  private syncRoom() {
    if (this.status !== "online" || this.joining !== null) return;
    if (this.wantRoom === null) {
      if (this.serverRoom !== null && this.raw({ t: "leave" })) {
        this.serverRoom = null;
        this.roomReady = false;
      }
      return;
    }
    if (this.roomReady && this.serverRoom === this.wantRoom) return;
    const room = this.wantRoom;
    const since = this.serverRoom === room && this.room === room ? this.lastSeq : undefined;
    const birthday = this.serverRoom !== room && this.isBirthday?.() ? true : undefined;
    if (this.raw({ t: "join", room, since, birthday })) this.joining = room;
  }

  private clearSendTimer() {
    if (this.sendTimer) clearTimeout(this.sendTimer);
    this.sendTimer = null;
  }

  private flushPending() {
    if (!this.roomReady || this.joining !== null || this.room !== this.wantRoom || this.inFlight) return;
    this.clearSendTimer();
    let next: Drawing | undefined;
    for (const { room, drawing } of this.pending.values()) {
      if (room !== this.room) continue;
      next = drawing;
      break;
    }
    if (!next) return;

    const now = Date.now();
    this.sendTimes = this.sendTimes.filter((sent) => now - sent < RATE_LIMIT_WINDOW_MS);
    const windowEnds = this.sendTimes.length >= RATE_LIMIT_MESSAGES ? this.sendTimes[0] + RATE_LIMIT_WINDOW_MS : 0;
    const wait = Math.max(this.retrySendAt, windowEnds) - now;
    if (wait > 0) {
      this.sendTimer = setTimeout(() => this.flushPending(), wait);
      return;
    }
    if (!this.raw(next)) return;
    this.sendTimes.push(now);
    this.inFlight = next.id;
    // A dropped ACK (including a connection-level rate limit) is safe to retry after resuming.
    this.sendTimer = setTimeout(() => this.lost(), ACK_TIMEOUT_MS);
  }

  private finishSend(id: string, retry: boolean) {
    if (!retry) this.pending.delete(id);
    if (this.inFlight !== id) return;
    this.inFlight = null;
    this.clearSendTimer();
    if (retry) this.retrySendAt = Date.now() + RATE_LIMIT_WINDOW_MS;
    this.flushPending();
  }

  // ---- server messages -----------------------------------------------------

  private clearRoom(room: number) {
    this.room = null;
    this.members = [];
    this.emit({ t: "left", room });
  }

  private onServer(m: ServerMsg) {
    switch (m.t) {
      case "welcome": {
        this.clearConnectTimer();
        this.fixedKeepalive = m.keepalive === "fixed";
        this.retry = 0;
        this.me = m.you;
        this.privateSafety?.syncBlocks(m.privateBlocks, this.members);
        this.resume = m.resume;
        store.set(`pc:resume:${this.session}`, m.resume);
        this.counts = m.counts;
        this.serverRoom = m.room;
        this.setStatus("online");
        this.emit({ t: "counts", counts: m.counts });
        if (m.room === null && this.wantRoom === null && this.room !== null) this.clearRoom(this.room);
        this.syncRoom();
        return;
      }
      case "counts":
        this.counts = m.counts;
        this.emit({ t: "counts", counts: m.counts });
        return;
      case "joined": {
        const fresh = this.serverRoom !== m.room || this.room !== m.room || m.seq < this.lastSeq;
        this.serverRoom = m.room;
        this.joining = null;
        this.roomReady = false;
        if (this.wantRoom !== m.room) {
          this.syncRoom();
          return;
        }
        this.room = m.room;
        this.members = m.members;
        this.me = m.members.find((member) => member.id === this.me?.id) ?? this.me;
        this.roomReady = true;
        if (fresh) {
          this.lastSeq = m.seq;
          this.seenIds.clear();
        }
        this.emit({ t: "joined", room: m.room, members: m.members, birthday: m.birthday });
        this.flushPending();
        return;
      }
      case "full":
        this.joining = null;
        if (this.wantRoom === m.room) this.wantRoom = this.serverRoom;
        this.emit({ t: "full", room: m.room });
        if (this.serverRoom === null && this.wantRoom === null) this.clearRoom(m.room);
        this.syncRoom();
        this.flushPending();
        return;
      case "left":
        this.roomReady = false;
        this.clearRoom(m.room);
        return;
      case "member_join":
        if (m.room !== this.room) return;
        this.members = [...this.members.filter((x) => x.id !== m.member.id), m.member];
        this.emit({ t: "member_join", member: m.member, birthday: m.birthday });
        return;
      case "member_leave":
        if (m.room !== this.room) return;
        this.members = this.members.filter((x) => x.id !== m.member.id);
        this.emit({ t: "member_leave", member: m.member });
        return;
      case "member_update":
        if (m.room !== this.room) return;
        this.members = this.members.map((x) => (x.id === m.member.id ? m.member : x));
        if (m.member.id === this.me?.id) this.me = m.member;
        this.emit({ t: "member_update", member: m.member });
        return;
      case "message": {
        const msg = m.msg;
        if (!this.roomReady || !msg || msg.room !== this.room || msg.seq <= this.lastSeq) return;
        const key = msg.from.id + ":" + msg.id;
        if (this.seenIds.has(key)) return;
        this.lastSeq = msg.seq;
        this.seenIds.add(key);
        if (this.seenIds.size > SEEN_IDS_MAX) this.seenIds.delete(this.seenIds.values().next().value!);
        if (this.muted.has(msg.from.id) || this.privateSafety?.hides(msg.from.peer)) return;
        this.emit({ t: "message", msg });
        return;
      }
      case "ack":
        this.finishSend(m.id, false);
        return;
      case "error":
        if (m.id) this.finishSend(m.id, m.code === "rate_limited");
        this.emit({ t: "error", code: m.code, message: m.message, id: m.id });
        return;
      case "reported":
        this.emit({ t: "reported", member: m.member });
        return;
      case "private_blocks":
        this.privateSafety?.syncBlocks(m, this.members);
        return;
      case "pong":
        return;
    }
  }

  // ---- public API ----------------------------------------------------------

  join(room: number) {
    this.wantRoom = room;
    this.syncRoom();
  }

  leave() {
    this.wantRoom = null;
    this.pending.clear();
    this.syncRoom();
  }

  /** Queue a composed message; retried on reconnect until acked (server de-dupes by id). */
  send(w: number, h: number, data: string, description?: string) {
    if (this.wantRoom === null) return;
    const room = this.room ?? this.wantRoom;
    const id = uuid().replace(/-/g, "").slice(0, 24);
    this.pending.set(id, { room, drawing: { t: "send", id, w, h, data, description } });
    this.flushPending();
    return id;
  }

  /** Number of composed messages not yet acknowledged by the server. */
  get pendingCount() {
    return this.pending.size;
  }

  private publicProfile() {
    const profile = this.profile();
    return { ...profile, message: sanitizeProfileMessage(profile.message) ?? undefined };
  }

  updateProfile() {
    this.raw({ t: "profile", ...this.publicProfile() });
  }

  // ---- safety: local mute + report ------------------------------------------

  private loadMuted(): string[] {
    try {
      const v = JSON.parse(store.get(`pc:mute:${this.session}`) ?? "[]");
      return Array.isArray(v) ? v.filter((x) => typeof x === "string").slice(-MUTE_MAX) : [];
    } catch {
      return [];
    }
  }

  private saveMuted() {
    store.set(`pc:mute:${this.session}`, JSON.stringify([...this.muted].slice(-MUTE_MAX)));
  }

  /**
   * Hide a member's messages on this device only (nobody else is told).
   * Stored per session in sessionStorage. Member ids are per seat, so a muted
   * person who comes back as a new seat (after the resume grace) is not muted.
   */
  mute(id: string) {
    if (!id || id === this.me?.id || this.muted.has(id)) return;
    this.muted.add(id);
    this.saveMuted();
    this.emit({ t: "mute", id, muted: true });
  }

  unmute(id: string) {
    if (!this.muted.delete(id)) return;
    this.saveMuted();
    this.emit({ t: "mute", id, muted: false });
  }

  isMuted(id: string) {
    return this.muted.has(id);
  }

  changeBlock(peer: string, blocked: boolean) {
    if (this.privateSafety?.supported && this.status === "online" && peer !== this.me?.peer) {
      this.raw({ t: "private_block", peer, blocked });
    }
  }

  /** Report a member (optionally a specific message by seq) to the operator. */
  report(memberId: string, seq?: number) {
    return this.raw({ t: "report", member: memberId, seq });
  }

  close() {
    this.closed = true;
    this.privateSafety?.dispose();
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.unlisten?.();
    this.clearSendTimer();
    this.pending.clear();
    const ws = this.ws;
    this.ws = null;
    this.clearConnectTimer();
    this.stopPings();
    if (ws) {
      ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null;
      ws.close();
    }
    this.setStatus("offline");
  }

  /** Power-off ends the room membership and forgets the resume token. */
  shutdown() {
    this.raw({ t: "leave" });
    this.dropResume();
    this.close();
  }
}
