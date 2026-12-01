import { randomBytes } from "node:crypto";
import {
  ROOM_CAPACITY,
  ROOM_COUNT,
  ROOM_REPLAY_BUFFER,
  RATE_LIMIT_MESSAGES,
  RATE_LIMIT_WINDOW_MS,
  RESUME_GRACE_MS,
  parseClientMsg,
  type ChatMessage,
  type ClientMsg,
  type ErrorCode,
  type Member,
  type ServerMsg,
} from "@pictochat/shared";

/** Transport-agnostic connection handle (a WebSocket in production, a fake in tests). */
export interface Socket {
  send(msg: ServerMsg): void;
  close(code?: number, reason?: string): void;
}

/** WebSocket close codes used by the hub (4000-4999 are application-defined). */
export const CLOSE = {
  /** Another connection resumed this seat (e.g. a duplicated browser tab). */
  REPLACED: 4000,
  /** No `hello` arrived in time. */
  HELLO_TIMEOUT: 4001,
  /** Too many invalid or rate-limited frames. */
  POLICY: 1008,
  /** Server/session capacity reached; try again later. */
  TRY_AGAIN: 1013,
} as const;

interface Seat {
  member: Member;
  resume: string;
  session: Session;
  room: number | null;
  socket: Socket | null;
  /** Timer that frees the seat after a disconnect grace period. */
  graceTimer: ReturnType<typeof setTimeout> | null;
  sendTimes: number[];
  reportTimes: number[];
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
  /**
   * client message id -> assigned seq. Session-wide (not per seat) so that a
   * retry still de-duplicates when the sender's seat could not be resumed and
   * the retry arrives from a brand-new seat.
   */
  recentIds: Map<string, number>;
}

const newId = (bytes = 9) => randomBytes(bytes).toString("base64url");

const RECENT_IDS_PER_SESSION = 512;

export interface HubOptions {
  graceMs?: number;
  now?: () => number;
  /** Close sockets that have not sent `hello` within this many ms. 0 disables. */
  helloTimeoutMs?: number;
  /** Global caps (protect a single small machine). */
  maxSessions?: number;
  maxSeats?: number;
  maxSeatsPerSession?: number;
  /** Invalid / over-limit frames tolerated per connection before it is closed. */
  maxStrikes?: number;
  /** Control-frame token bucket (all frames, including pings). */
  frameBurst?: number;
  framesPerSecond?: number;
  /** Reports a seat may file per minute. */
  reportsPerMinute?: number;
  log?: (line: string) => void;
}

/** Token bucket for generic frame flood protection. */
class Bucket {
  private tokens: number;
  private last: number;
  constructor(
    private burst: number,
    private perSec: number,
    private now: () => number,
  ) {
    this.tokens = burst;
    this.last = now();
  }
  take(): boolean {
    const t = this.now();
    this.tokens = Math.min(this.burst, this.tokens + ((t - this.last) / 1000) * this.perSec);
    this.last = t;
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
}

export interface Connection {
  /** Feed a raw text frame (null for binary/undecodable frames). */
  frame(raw: string | null): void;
  /** Feed an already-validated message. */
  message(msg: ClientMsg): void;
  close(): void;
}

/**
 * All PictoChat state lives here: sessions (invite codes) -> 4 rooms -> seats.
 * Single process, in-memory and ephemeral by design.
 */
export class Hub {
  private sessions = new Map<string, Session>();
  private byResume = new Map<string, Seat>();
  private seatCount = 0;
  private graceMs: number;
  private now: () => number;
  private opts: Required<Omit<HubOptions, "graceMs" | "now">>;

  constructor(opts: HubOptions = {}) {
    this.graceMs = opts.graceMs ?? RESUME_GRACE_MS;
    this.now = opts.now ?? Date.now;
    this.opts = {
      helloTimeoutMs: opts.helloTimeoutMs ?? 10_000,
      maxSessions: opts.maxSessions ?? 2_000,
      maxSeats: opts.maxSeats ?? 4_000,
      maxSeatsPerSession: opts.maxSeatsPerSession ?? ROOM_COUNT * ROOM_CAPACITY + 32,
      maxStrikes: opts.maxStrikes ?? 10,
      frameBurst: opts.frameBurst ?? 40,
      framesPerSecond: opts.framesPerSecond ?? 4,
      reportsPerMinute: opts.reportsPerMinute ?? 5,
      log: opts.log ?? ((line) => console.log(line)),
    };
  }

  stats() {
    return { sessions: this.sessions.size, seats: this.seatCount };
  }

  /** Bind a freshly-connected socket. Returns a handler for its frames and close. */
  connect(socket: Socket): Connection {
    let seat: Seat | null = null;
    let strikes = 0;
    let closed = false;
    const bucket = new Bucket(this.opts.frameBurst, this.opts.framesPerSecond, this.now);
    let helloTimer: ReturnType<typeof setTimeout> | null =
      this.opts.helloTimeoutMs > 0
        ? setTimeout(() => {
            helloTimer = null;
            if (!seat && !closed) socket.close(CLOSE.HELLO_TIMEOUT, "hello timeout");
          }, this.opts.helloTimeoutMs)
        : null;
    const clearHello = () => {
      if (helloTimer) clearTimeout(helloTimer);
      helloTimer = null;
    };
    const strike = (code: ErrorCode, message: string) => {
      this.err(socket, code, message);
      if (++strikes > this.opts.maxStrikes && !closed) socket.close(CLOSE.POLICY, "too many bad frames");
    };

    const message = (msg: ClientMsg) => {
      if (closed) return;
      if (!seat) {
        if (msg.t !== "hello") return strike("bad_request", "hello first");
        const s = this.hello(socket, msg);
        if (s) {
          seat = s;
          clearHello();
        }
        return;
      }
      // A newer connection resumed this seat; ignore stragglers from the old one.
      if (seat.socket !== socket) return;
      this.handle(seat, msg);
    };

    return {
      frame: (raw) => {
        if (closed) return;
        if (!bucket.take()) return strike("rate_limited", "too many frames");
        const msg = raw === null ? null : parseClientMsg(raw);
        if (!msg) return strike("bad_request", "invalid frame");
        message(msg);
      },
      message,
      close: () => {
        if (closed) return;
        closed = true;
        clearHello();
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
        recentIds: new Map(),
      };
      this.sessions.set(code, s);
    }
    return s;
  }

  private hello(socket: Socket, msg: Extract<ClientMsg, { t: "hello" }>): Seat | null {
    const prior = msg.resume ? this.byResume.get(msg.resume) : undefined;
    if (prior && prior.session.code === msg.session) {
      // Reclaim the seat: cancel grace, swap sockets.
      if (prior.graceTimer) clearTimeout(prior.graceTimer);
      prior.graceTimer = null;
      const old = prior.socket;
      prior.socket = socket;
      if (old && old !== socket) old.close(CLOSE.REPLACED, "replaced");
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
    const existing = this.sessions.get(msg.session);
    const busy =
      this.seatCount >= this.opts.maxSeats ||
      (!existing && this.sessions.size >= this.opts.maxSessions) ||
      (existing && existing.seats.size >= this.opts.maxSeatsPerSession);
    if (busy) {
      this.err(socket, "busy", "server is full, try again later");
      socket.close(CLOSE.TRY_AGAIN, "busy");
      return null;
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
      reportTimes: [],
    };
    session.seats.add(seat);
    this.seatCount++;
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
      case "report":
        return this.report(seat, msg.member, msg.seq);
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
    if (seat.member.nickname === nickname && seat.member.color === color) return;
    seat.member = { ...seat.member, nickname, color };
    if (seat.room !== null) this.toRoom(seat.session, seat.room, { t: "member_update", room: seat.room, member: seat.member });
  }

  private post(seat: Seat, msg: Extract<ClientMsg, { t: "send" }>) {
    const s = seat.session;
    const dup = s.recentIds.get(msg.id);
    if (dup !== undefined) {
      // A retry of something already delivered: ack again, never rebroadcast.
      seat.socket?.send({ t: "ack", id: msg.id, seq: dup });
      return;
    }
    if (seat.room === null) return this.err(seat.socket, "not_in_room", "join a room first", msg.id);
    const t = this.now();
    seat.sendTimes = seat.sendTimes.filter((x) => t - x < RATE_LIMIT_WINDOW_MS);
    if (seat.sendTimes.length >= RATE_LIMIT_MESSAGES) {
      return this.err(seat.socket, "rate_limited", "slow down", msg.id);
    }
    seat.sendTimes.push(t);
    const room = s.rooms[seat.room];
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
    s.recentIds.set(msg.id, chat.seq);
    if (s.recentIds.size > RECENT_IDS_PER_SESSION) s.recentIds.delete(s.recentIds.keys().next().value!);
    // Everyone (including the sender) receives the canonical message in seq order.
    this.toRoom(s, seat.room, { t: "message", msg: chat });
    seat.socket?.send({ t: "ack", id: msg.id, seq: chat.seq });
  }

  /**
   * Moderation report. Logged as one line to stdout for an operator to act on;
   * contains only opaque ids, the room and the reported member's nickname.
   */
  private report(seat: Seat, memberId: string, seq?: number) {
    const t = this.now();
    seat.reportTimes = seat.reportTimes.filter((x) => t - x < 60_000);
    if (seat.reportTimes.length >= this.opts.reportsPerMinute) {
      return this.err(seat.socket, "rate_limited", "too many reports");
    }
    let target: Seat | undefined;
    for (const x of seat.session.seats) if (x.member.id === memberId) target = x;
    // Allow reporting the author of a message still in the replay buffer even if they left.
    let nickname = target?.member.nickname;
    let room = target?.room ?? seat.room;
    if (!target && seq !== undefined && seat.room !== null) {
      const m = seat.session.rooms[seat.room].replay.find((x) => x.seq === seq && x.from.id === memberId);
      if (m) {
        nickname = m.from.nickname;
        room = m.room;
      }
    }
    if (nickname === undefined || memberId === seat.member.id) {
      return this.err(seat.socket, "bad_request", "unknown member");
    }
    seat.reportTimes.push(t);
    this.opts.log(
      `[report] ${JSON.stringify({
        at: new Date(t).toISOString(),
        session: seat.session.code,
        room,
        reported: memberId,
        nickname,
        seq: seq ?? null,
        reporter: seat.member.id,
      })}`,
    );
    seat.socket?.send({ t: "reported", member: memberId });
  }

  private disconnect(seat: Seat) {
    seat.socket = null;
    if (seat.graceTimer) clearTimeout(seat.graceTimer);
    seat.graceTimer = setTimeout(() => this.evict(seat), this.graceMs);
  }

  private evict(seat: Seat) {
    seat.graceTimer = null;
    if (seat.socket) return;
    this.leave(seat, false);
    const s = seat.session;
    if (s.seats.delete(seat)) this.seatCount--;
    this.byResume.delete(seat.resume);
    if (s.seats.size === 0) this.sessions.delete(s.code);
  }

  private err(socket: Socket | null, code: ErrorCode, message: string, id?: string) {
    socket?.send(id === undefined ? { t: "error", code, message } : { t: "error", code, message, id });
  }
}
