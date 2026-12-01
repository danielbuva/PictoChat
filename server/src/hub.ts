import { randomBytes } from "node:crypto";
import {
  ROOM_CAPACITY,
  ROOM_COUNT,
  ROOM_REPLAY_BUFFER,
  RATE_LIMIT_MESSAGES,
  RATE_LIMIT_WINDOW_MS,
  RESUME_GRACE_MS,
  type ChatMessage,
  type ClientMsg,
  type Member,
  type ServerMsg,
} from "@pictochat/shared";

/** Transport-agnostic connection handle (a WebSocket in production, a fake in tests). */
export interface Socket {
  send(msg: ServerMsg): void;
  close(code?: number, reason?: string): void;
}

interface Seat {
  member: Member;
  resume: string;
  session: Session;
  room: number | null;
  socket: Socket | null;
  /** Timer that frees the seat after a disconnect grace period. */
  graceTimer: ReturnType<typeof setTimeout> | null;
  sendTimes: number[];
  /** client message id -> assigned seq, for de-duplicating retries */
  recentIds: Map<string, number>;
}

interface Room {
  seats: Set<Seat>;
  seq: number;
  replay: ChatMessage[];
}

interface Session {
  code: string;
  rooms: Room[];
  seats: Set<Seat>;
}

const newId = (bytes = 9) => randomBytes(bytes).toString("base64url");

export interface HubOptions {
  graceMs?: number;
  now?: () => number;
}

/**
 * All PictoChat state lives here: sessions (invite codes) -> 4 rooms -> seats.
 * Single process, in-memory and ephemeral by design.
 */
export class Hub {
  private sessions = new Map<string, Session>();
  private byResume = new Map<string, Seat>();
  private graceMs: number;
  private now: () => number;

  constructor(opts: HubOptions = {}) {
    this.graceMs = opts.graceMs ?? RESUME_GRACE_MS;
    this.now = opts.now ?? Date.now;
  }

  stats() {
    let seats = 0;
    for (const s of this.sessions.values()) seats += s.seats.size;
    return { sessions: this.sessions.size, seats };
  }

  /** Bind a freshly-connected socket. Returns a handler for its messages and close. */
  connect(socket: Socket) {
    let seat: Seat | null = null;
    return {
      message: (msg: ClientMsg) => {
        if (!seat) {
          if (msg.t !== "hello") return this.err(socket, "bad_request", "hello first");
          seat = this.hello(socket, msg);
          return;
        }
        this.handle(seat, msg);
      },
      close: () => {
        if (seat && seat.socket === socket) this.disconnect(seat);
      },
    };
  }

  private session(code: string): Session {
    let s = this.sessions.get(code);
    if (!s) {
      s = {
        code,
        seats: new Set(),
        rooms: Array.from({ length: ROOM_COUNT }, () => ({ seats: new Set<Seat>(), seq: 0, replay: [] })),
      };
      this.sessions.set(code, s);
    }
    return s;
  }

  private hello(socket: Socket, msg: Extract<ClientMsg, { t: "hello" }>): Seat {
    const prior = msg.resume ? this.byResume.get(msg.resume) : undefined;
    if (prior && prior.session.code === msg.session) {
      // Reclaim the seat: cancel grace, swap sockets.
      if (prior.graceTimer) clearTimeout(prior.graceTimer);
      prior.graceTimer = null;
      const old = prior.socket;
      prior.socket = socket;
      if (old && old !== socket) old.close(4000, "replaced");
      socket.send({
        t: "welcome",
        you: prior.member,
        resume: prior.resume,
        counts: this.counts(prior.session),
        room: prior.room,
      });
      if (prior.member.nickname !== msg.nickname || prior.member.color !== msg.color) {
        this.profile(prior, msg.nickname, msg.color);
      }
      return prior;
    }
    const session = this.session(msg.session);
    const seat: Seat = {
      member: { id: newId(), nickname: msg.nickname, color: msg.color },
      resume: newId(18),
      session,
      room: null,
      socket,
      graceTimer: null,
      sendTimes: [],
      recentIds: new Map(),
    };
    session.seats.add(seat);
    this.byResume.set(seat.resume, seat);
    socket.send({ t: "welcome", you: seat.member, resume: seat.resume, counts: this.counts(session), room: null });
    return seat;
  }

  private handle(seat: Seat, msg: ClientMsg) {
    switch (msg.t) {
      case "hello":
        return this.err(seat.socket, "bad_request", "already greeted");
      case "ping":
        return seat.socket?.send({ t: "pong", n: msg.n });
      case "join":
        return this.join(seat, msg.room, msg.since);
      case "leave":
        return this.leave(seat);
      case "profile":
        return this.profile(seat, msg.nickname, msg.color);
      case "send":
        return this.post(seat, msg);
    }
  }

  private counts(s: Session) {
    return s.rooms.map((r) => r.seats.size);
  }

  private broadcastCounts(s: Session) {
    const counts = this.counts(s);
    for (const seat of s.seats) seat.socket?.send({ t: "counts", counts });
  }

  private toRoom(s: Session, room: number, msg: ServerMsg, except?: Seat) {
    for (const seat of s.rooms[room].seats) if (seat !== except) seat.socket?.send(msg);
  }

  private join(seat: Seat, roomIdx: number, since?: number) {
    const s = seat.session;
    const room = s.rooms[roomIdx];
    if (seat.room === roomIdx) {
      // Resume path: re-send room state and any messages missed while away.
      seat.socket?.send({ t: "joined", room: roomIdx, members: [...room.seats].map((x) => x.member), seq: room.seq });
      if (since !== undefined) for (const m of room.replay) if (m.seq > since) seat.socket?.send({ t: "message", msg: m });
      return;
    }
    if (room.seats.size >= ROOM_CAPACITY) {
      seat.socket?.send({ t: "full", room: roomIdx });
      return;
    }
    if (seat.room !== null) this.leave(seat, false);
    room.seats.add(seat);
    seat.room = roomIdx;
    seat.socket?.send({ t: "joined", room: roomIdx, members: [...room.seats].map((x) => x.member), seq: room.seq });
    this.toRoom(s, roomIdx, { t: "member_join", room: roomIdx, member: seat.member }, seat);
    this.broadcastCounts(s);
  }

  private leave(seat: Seat, notifySelf = true) {
    if (seat.room === null) return;
    const s = seat.session;
    const roomIdx = seat.room;
    s.rooms[roomIdx].seats.delete(seat);
    seat.room = null;
    this.toRoom(s, roomIdx, { t: "member_leave", room: roomIdx, member: seat.member });
    if (notifySelf) seat.socket?.send({ t: "left", room: roomIdx });
    this.broadcastCounts(s);
  }

  private profile(seat: Seat, nickname: string, color: number) {
    seat.member = { ...seat.member, nickname, color };
    if (seat.room !== null) this.toRoom(seat.session, seat.room, { t: "member_update", room: seat.room, member: seat.member });
  }

  private post(seat: Seat, msg: Extract<ClientMsg, { t: "send" }>) {
    if (seat.room === null) return this.err(seat.socket, "not_in_room", "join a room first", msg.id);
    const dup = seat.recentIds.get(msg.id);
    if (dup !== undefined) {
      seat.socket?.send({ t: "ack", id: msg.id, seq: dup });
      return;
    }
    const t = this.now();
    seat.sendTimes = seat.sendTimes.filter((x) => t - x < RATE_LIMIT_WINDOW_MS);
    if (seat.sendTimes.length >= RATE_LIMIT_MESSAGES) {
      return this.err(seat.socket, "rate_limited", "slow down", msg.id);
    }
    seat.sendTimes.push(t);
    const room = seat.session.rooms[seat.room];
    const chat: ChatMessage = {
      seq: ++room.seq,
      room: seat.room,
      id: msg.id,
      from: seat.member,
      w: msg.w,
      h: msg.h,
      data: msg.data,
      ts: t,
    };
    room.replay.push(chat);
    if (room.replay.length > ROOM_REPLAY_BUFFER) room.replay.shift();
    seat.recentIds.set(msg.id, chat.seq);
    if (seat.recentIds.size > 100) seat.recentIds.delete(seat.recentIds.keys().next().value!);
    // Everyone (including the sender) receives the canonical message in seq order.
    this.toRoom(seat.session, seat.room, { t: "message", msg: chat });
    seat.socket?.send({ t: "ack", id: msg.id, seq: chat.seq });
  }

  private disconnect(seat: Seat) {
    seat.socket = null;
    seat.graceTimer = setTimeout(() => this.evict(seat), this.graceMs);
  }

  private evict(seat: Seat) {
    if (seat.socket) return;
    this.leave(seat, false);
    const s = seat.session;
    s.seats.delete(seat);
    this.byResume.delete(seat.resume);
    if (s.seats.size === 0) this.sessions.delete(s.code);
  }

  private err(socket: Socket | null, code: Extract<ServerMsg, { t: "error" }>["code"], message: string, id?: string) {
    socket?.send({ t: "error", code, message, id });
  }
}
