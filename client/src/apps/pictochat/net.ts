import {
  PROTOCOL_VERSION,
  ROOM_COUNT,
  type ChatMessage,
  type ClientMsg,
  type Member,
  type ServerMsg,
} from "@pictochat/shared";

export type NetStatus = "connecting" | "online" | "offline";

export type NetEvent =
  | { t: "status"; status: NetStatus }
  | { t: "counts"; counts: number[] }
  | { t: "joined"; room: number; members: Member[] }
  | { t: "full"; room: number }
  | { t: "left"; room: number }
  | { t: "member_join"; member: Member }
  | { t: "member_leave"; member: Member }
  | { t: "member_update"; member: Member }
  | { t: "message"; msg: ChatMessage }
  | { t: "mute"; id: string; muted: boolean }
  | { t: "reported"; member: string }
  | { t: "error"; code: string; message: string; id?: string };

export function wsUrl() {
  const override = import.meta.env.VITE_WS_URL as string | undefined;
  if (override) return override;
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${location.host}/ws`;
}

/** Client keepalive: ping this often while online... */
const PING_EVERY_MS = 15_000;
/** ...and treat the socket as dead if nothing arrives this long after a ping. */
const PONG_TIMEOUT_MS = 6_000;
/** Faster liveness probe after the tab returns to the foreground / network returns. */
const WAKE_TIMEOUT_MS = 3_000;
const BACKOFF_BASE_MS = 400;
const BACKOFF_MAX_MS = 10_000;
const SEEN_IDS_MAX = 512;
const MUTE_MAX = 200;

/** Server close codes (see server/src/hub.ts CLOSE). */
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
 * Reconnecting PictoChat connection. Survives network drops by resuming its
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
  private pending = new Map<string, ClientMsg>();
  private wantRoom: number | null = null;
  private retry = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private deadTimer: ReturnType<typeof setTimeout> | null = null;
  private pingN = 0;
  private closed = false;
  private handlers = new Set<(e: NetEvent) => void>();
  private muted: Set<string>;
  private unlisten: (() => void) | null = null;

  constructor(
    readonly session: string,
    private profile: () => { nickname: string; color: number },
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
      ws = new WebSocket(wsUrl());
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.ws = ws;
    ws.onopen = () => {
      if (this.ws !== ws) return;
      const p = this.profile();
      this.raw({ t: "hello", v: PROTOCOL_VERSION, session: this.session, nickname: p.nickname, color: p.color, resume: this.resume ?? undefined });
      this.startPings();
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
    this.stopPings();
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

  private stopPings() {
    if (this.pingTimer) clearInterval(this.pingTimer);
    if (this.deadTimer) clearTimeout(this.deadTimer);
    this.pingTimer = this.deadTimer = null;
  }

  /** Send a ping; if nothing at all comes back within `timeout`, recycle the socket. */
  private probe(timeout: number) {
    if (!this.raw({ t: "ping", n: ++this.pingN })) return;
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

  // ---- server messages -----------------------------------------------------

  private onServer(m: ServerMsg) {
    switch (m.t) {
      case "welcome": {
        const resumed = this.resume !== null && this.resume === m.resume;
        this.retry = 0;
        this.me = m.you;
        this.resume = m.resume;
        store.set(`pc:resume:${this.session}`, m.resume);
        this.counts = m.counts;
        this.setStatus("online");
        this.emit({ t: "counts", counts: m.counts });
        if (resumed && m.room !== null && m.room === this.wantRoom) {
          // Our seat survived: ask for the messages we missed.
          this.raw({ t: "join", room: m.room, since: this.lastSeq });
        } else if (resumed && m.room !== null && this.wantRoom === null) {
          // We asked to leave while offline.
          this.raw({ t: "leave" });
        } else if (this.wantRoom !== null) {
          // New seat (grace expired / server restarted) or a room switch made
          // while offline: join as a fresh member of that room.
          if (!resumed) this.room = null;
          this.raw({ t: "join", room: this.wantRoom });
        } else if (this.room !== null) {
          this.room = null;
          this.members = [];
          this.emit({ t: "left", room: -1 });
        }
        // Retry unacknowledged sends; the server de-dupes by id session-wide.
        for (const p of this.pending.values()) this.raw(p);
        return;
      }
      case "counts":
        this.counts = m.counts;
        this.emit({ t: "counts", counts: m.counts });
        return;
      case "joined": {
        // A different room, or the server's seq went backwards (the session
        // was recreated after a restart): start ordering from scratch.
        const fresh = this.room !== m.room || m.seq < this.lastSeq;
        this.room = m.room;
        this.wantRoom = m.room;
        this.members = m.members;
        if (fresh) {
          this.lastSeq = m.seq;
          this.seenIds.clear();
        }
        this.emit({ t: "joined", room: m.room, members: m.members });
        return;
      }
      case "full":
        if (this.wantRoom === m.room) this.wantRoom = this.room;
        this.emit({ t: "full", room: m.room });
        // Rejoin after losing our seat failed because the room filled up:
        // send the UI back to the room list.
        if (this.room === null) this.emit({ t: "left", room: m.room });
        return;
      case "left":
        this.room = null;
        this.wantRoom = null;
        this.members = [];
        this.emit({ t: "left", room: m.room });
        return;
      case "member_join":
        if (m.room !== this.room) return;
        this.members = [...this.members.filter((x) => x.id !== m.member.id), m.member];
        this.emit({ t: "member_join", member: m.member });
        return;
      case "member_leave":
        if (m.room !== this.room) return;
        this.members = this.members.filter((x) => x.id !== m.member.id);
        this.emit({ t: "member_leave", member: m.member });
        return;
      case "member_update":
        if (m.room !== this.room) return;
        this.members = this.members.map((x) => (x.id === m.member.id ? m.member : x));
        this.emit({ t: "member_update", member: m.member });
        return;
      case "message": {
        const msg = m.msg;
        if (!msg || msg.room !== this.room || msg.seq <= this.lastSeq) return;
        const key = msg.from.id + ":" + msg.id;
        if (this.seenIds.has(key)) return;
        this.lastSeq = msg.seq;
        this.seenIds.add(key);
        if (this.seenIds.size > SEEN_IDS_MAX) this.seenIds.delete(this.seenIds.values().next().value!);
        if (this.muted.has(msg.from.id)) return;
        this.emit({ t: "message", msg });
        return;
      }
      case "ack":
        this.pending.delete(m.id);
        return;
      case "error":
        if (m.id) this.pending.delete(m.id);
        this.emit({ t: "error", code: m.code, message: m.message, id: m.id });
        return;
      case "reported":
        this.emit({ t: "reported", member: m.member });
        return;
      case "pong":
        return;
    }
  }

  // ---- public API ----------------------------------------------------------

  join(room: number) {
    this.wantRoom = room;
    this.raw({ t: "join", room });
  }

  leave() {
    this.wantRoom = null;
    this.pending.clear();
    this.raw({ t: "leave" });
  }

  /** Queue a composed message; retried on reconnect until acked (server de-dupes by id). */
  send(w: number, h: number, data: string) {
    const id = crypto.randomUUID().replace(/-/g, "").slice(0, 24);
    const m: ClientMsg = { t: "send", id, w, h, data };
    this.pending.set(id, m);
    this.raw(m);
    return id;
  }

  /** Number of composed messages not yet acknowledged by the server. */
  get pendingCount() {
    return this.pending.size;
  }

  updateProfile() {
    const p = this.profile();
    this.raw({ t: "profile", nickname: p.nickname, color: p.color });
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

  /** Report a member (optionally a specific message by seq) to the operator. */
  report(memberId: string, seq?: number) {
    return this.raw(seq === undefined ? { t: "report", member: memberId } : { t: "report", member: memberId, seq });
  }

  close() {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.unlisten?.();
    const ws = this.ws;
    this.ws = null;
    this.stopPings();
    if (ws) {
      ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null;
      ws.close();
    }
    this.setStatus("offline");
  }
}
