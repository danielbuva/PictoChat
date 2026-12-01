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
  joinedAtSeq: number;
  awaitingReplay: boolean;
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
export const MAX_REPLAY_BYTES = 16 * 1024 * 1024;

/** Account conservatively for UTF-16 payloads and per-entry metadata. */
const replaySize = (msg: ChatMessage) => msg.data.length * 2 + 256;

export interface HubOptions {
  graceMs?: number;
  now?: () => number;
  /** Close sockets that have not sent `hello` within this many ms. 0 disables. */
  helloTimeoutMs?: number;
  /** Global caps (protect a single small machine). */
  maxSessions?: number;
  maxSeats?: number;
  maxSeatsPerSession?: number;
  maxReplayBytes?: number;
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
  private replayBytes = 0;
  /** Insertion order gives us the oldest buffered message across all sessions. */
  private replayRooms = new Map<ChatMessage, Room>();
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
      maxReplayBytes: Math.max(0, opts.maxReplayBytes ?? MAX_REPLAY_BYTES),
      maxStrikes: opts.maxStrikes ?? 10,
      frameBurst: opts.frameBurst ?? 40,
      framesPerSecond: opts.framesPerSecond ?? 4,
      reportsPerMinute: opts.reportsPerMinute ?? 5,
      log: opts.log ?? ((line) => console.log(line)),
    };
  }

  stats() {
    return { sessions: this.sessions.size, seats: this.seatCount, replayBytes: this.replayBytes };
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
      prior.awaitingReplay = prior.room !== null;
      if (old && old !== socket) old.close(CLOSE.REPLACED, "replaced");
      // A resumed seat receives its current profile in welcome and the roster on join.
      this.profile(prior, msg);
      socket.send({
        t: "welcome",
        you: prior.member,
        resume: prior.resume,
        counts: this.counts(prior.session),
        room: prior.room,
      });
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
      member: { id: newId(), nickname: msg.nickname, color: msg.color, message: msg.message || undefined },
      resume: newId(18),
      session,
      room: null,
      joinedAtSeq: 0,
      awaitingReplay: false,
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
        return this.join(seat, msg);
      case "leave":
        return this.leave(seat);
      case "profile":
        return this.profile(seat, msg);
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
    for (const seat of s.rooms[room].seats) {
      if (seat !== except && !seat.awaitingReplay) seat.socket?.send(msg);
    }
  }

  private join(seat: Seat, { room: roomIdx, since, birthday }: Extract<ClientMsg, { t: "join" }>) {
    const s = seat.session;
    const room = s.rooms[roomIdx];
    if (seat.room === roomIdx) {
      // Resume path: re-send room state and any messages missed while away.
      seat.socket?.send({ t: "joined", room: roomIdx, members: [...room.seats].map((x) => x.member), seq: room.seq });
      if (since !== undefined) {
        const floor = Math.max(since, seat.joinedAtSeq);
        for (const m of room.replay) if (m.seq > floor) seat.socket?.send({ t: "message", msg: m });
      }
      seat.awaitingReplay = false;
      return;
    }
    if (room.seats.size >= ROOM_CAPACITY) {
      seat.socket?.send({ t: "full", room: roomIdx });
      return;
    }
    if (seat.room !== null) this.leave(seat, false);
    room.seats.add(seat);
    seat.room = roomIdx;
    seat.joinedAtSeq = room.seq;
    seat.socket?.send({ t: "joined", room: roomIdx, members: [...room.seats].map((x) => x.member), seq: room.seq, birthday });
    this.toRoom(s, roomIdx, { t: "member_join", room: roomIdx, member: seat.member, birthday }, seat);
    this.broadcastCounts(s);
  }

  private leave(seat: Seat, notifySelf = true) {
    if (seat.room === null) return;
    const s = seat.session;
    const roomIdx = seat.room;
    const room = s.rooms[roomIdx];
    room.seats.delete(seat);
    if (room.seats.size === 0) {
      for (const msg of room.replay) this.releaseReplay(msg);
      room.replay.length = 0;
    }
    seat.room = null;
    seat.awaitingReplay = false;
    this.toRoom(s, roomIdx, { t: "member_leave", room: roomIdx, member: seat.member });
    if (notifySelf) seat.socket?.send({ t: "left", room: roomIdx });
    this.broadcastCounts(s);
  }

  private profile(seat: Seat, { nickname, color, message: rawMessage }: Omit<Member, "id">) {
    const message = rawMessage === undefined ? seat.member.message : rawMessage || undefined;
    if (seat.member.nickname === nickname && seat.member.color === color && seat.member.message === message) return;
    seat.member = { id: seat.member.id, nickname, color, message };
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
    if (seat.room === null || seat.awaitingReplay) {
      return this.err(seat.socket, "not_in_room", "join a room first", msg.id);
    }
    const t = this.now();
    seat.sendTimes = seat.sendTimes.filter((x) => t - x < RATE_LIMIT_WINDOW_MS);
    if (seat.sendTimes.length >= RATE_LIMIT_MESSAGES) {
      return this.err(seat.socket, "rate_limited", "slow down", msg.id);
    }
    seat.sendTimes.push(t);
    const room = s.rooms[seat.room];
    const { id, nickname, color } = seat.member;
    const chat: ChatMessage = {
      seq: ++room.seq,
      room: seat.room,
      id: msg.id,
      from: { id, nickname, color },
      w: msg.w,
      h: msg.h,
      data: msg.data,
      ts: t,
    };
    room.replay.push(chat);
    this.replayRooms.set(chat, room);
    this.replayBytes += replaySize(chat);
    if (room.replay.length > ROOM_REPLAY_BUFFER) this.releaseReplay(room.replay.shift()!);
    while (this.replayBytes > this.opts.maxReplayBytes) {
      const [oldest, oldestRoom] = this.replayRooms.entries().next().value!;
      oldestRoom.replay.shift();
      this.releaseReplay(oldest);
    }
    s.recentIds.set(msg.id, chat.seq);
    if (s.recentIds.size > RECENT_IDS_PER_SESSION) s.recentIds.delete(s.recentIds.keys().next().value!);
    // Everyone (including the sender) receives the canonical message in seq order.
    this.toRoom(s, seat.room, { t: "message", msg: chat });
    seat.socket?.send({ t: "ack", id: msg.id, seq: chat.seq });
  }

  private releaseReplay(msg: ChatMessage) {
    this.replayRooms.delete(msg);
    this.replayBytes -= replaySize(msg);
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
    if (memberId === seat.member.id) return this.err(seat.socket, "bad_request", "unknown member");
    let nickname: string;
    let room: number | null;
    if (seq === undefined) {
      const target = [...seat.session.seats].find((x) => x.member.id === memberId);
      if (!target) return this.err(seat.socket, "bad_request", "unknown member");
      nickname = target.member.nickname;
      room = target.room ?? seat.room;
    } else {
      const msg = seat.room === null || seq <= seat.joinedAtSeq
        ? undefined
        : seat.session.rooms[seat.room].replay.find((x) => x.seq === seq && x.from.id === memberId);
      if (!msg) return this.err(seat.socket, "bad_request", "unknown drawing");
      nickname = msg.from.nickname;
      room = msg.room;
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
