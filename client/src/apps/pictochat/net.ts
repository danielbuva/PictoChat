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
  | { t: "error"; code: string; message: string; id?: string };

export function wsUrl() {
  const override = import.meta.env.VITE_WS_URL as string | undefined;
  if (override) return override;
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${location.host}/ws`;
}

/**
 * Reconnecting PictoChat connection. Survives network drops by resuming its
 * server seat (same member id, same room) and replaying missed messages.
 * Messages are only shown when echoed back by the server, so every client
 * sees one canonical order.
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
  private closed = false;
  private handlers = new Set<(e: NetEvent) => void>();

  constructor(
    readonly session: string,
    private profile: () => { nickname: string; color: number },
  ) {
    try {
      this.resume = sessionStorage.getItem(`pc:resume:${session}`);
    } catch {}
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

  private open() {
    if (this.closed) return;
    this.setStatus("connecting");
    const ws = new WebSocket(wsUrl());
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      const p = this.profile();
      this.raw({ t: "hello", v: PROTOCOL_VERSION, session: this.session, nickname: p.nickname, color: p.color, resume: this.resume ?? undefined });
    };
    ws.onmessage = (ev) => {
      let m: ServerMsg;
      try {
        m = JSON.parse(ev.data);
      } catch {
        return;
      }
      this.onServer(m);
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.setStatus("offline");
      if (this.closed) return;
      const delay = Math.min(8000, 400 * 2 ** this.retry++) * (0.75 + Math.random() * 0.5);
      this.timer = setTimeout(() => this.open(), delay);
    };
  }

  private raw(m: ClientMsg) {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(m));
      return true;
    }
    return false;
  }

  private onServer(m: ServerMsg) {
    switch (m.t) {
      case "welcome": {
        const resumed = this.resume === m.resume;
        this.me = m.you;
        this.resume = m.resume;
        try {
          sessionStorage.setItem(`pc:resume:${this.session}`, m.resume);
        } catch {}
        this.counts = m.counts;
        this.setStatus("online");
        this.emit({ t: "counts", counts: m.counts });
        if (resumed && m.room !== null) {
          // Our seat survived: ask for missed messages.
          this.raw({ t: "join", room: m.room, since: this.lastSeq });
        } else if (this.wantRoom !== null) {
          this.lastSeq = 0;
          this.raw({ t: "join", room: this.wantRoom });
        } else if (m.room === null && this.room !== null) {
          this.room = null;
          this.emit({ t: "left", room: -1 });
        }
        for (const p of this.pending.values()) this.raw(p);
        return;
      }
      case "counts":
        this.counts = m.counts;
        this.emit({ t: "counts", counts: m.counts });
        return;
      case "joined": {
        const fresh = this.room !== m.room;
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
        this.wantRoom = null;
        this.emit({ t: "full", room: m.room });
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
        if (m.msg.room !== this.room || m.msg.seq <= this.lastSeq || this.seenIds.has(m.msg.id + m.msg.from.id)) return;
        this.lastSeq = m.msg.seq;
        this.seenIds.add(m.msg.id + m.msg.from.id);
        this.emit({ t: "message", msg: m.msg });
        return;
      }
      case "ack":
        this.pending.delete(m.id);
        return;
      case "error":
        if (m.id) this.pending.delete(m.id);
        this.emit({ t: "error", code: m.code, message: m.message, id: m.id });
        return;
      case "pong":
        return;
    }
  }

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

  updateProfile() {
    const p = this.profile();
    this.raw({ t: "profile", nickname: p.nickname, color: p.color });
  }

  close() {
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    this.ws?.close();
    this.ws = null;
  }
}
