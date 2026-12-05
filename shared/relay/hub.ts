import {
  PRIVATE_PREFERENCE_LIMIT,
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
  type PrivateBlocks,
  type ServerMsg,
} from "../src/index";

/** Transport-agnostic connection handle (a WebSocket in production, a fake in tests). */
export interface Socket {
  /** Whether the transport accepted the message for sending. */
  send(msg: ServerMsg): boolean;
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
  expiresAt: number | null;
  cancelGrace: (() => void) | null;
  sendTimes: number[];
  reportTimes: number[];
}

interface Room {
  seats: Set<Seat>;
  seq: number;
  replay: ChatMessage[];
}

/** Absent entries mean the drawing was sent normally to this room member. */
type ReplayStatus = "missed" | "withheld" | "report-only";

interface Session {
  code: string;
  rooms: Room[];
  seats: Set<Seat>;
  safety: Map<string, { seats: number; blocked: Set<string>; revision: number }>;
  /**
   * client message id -> assigned seq. Session-wide (not per seat) so that a
   * retry still de-duplicates when the sender's seat could not be resumed and
   * the retry arrives from a brand-new seat.
   */
  recentIds: Map<string, number>;
}

const RECENT_IDS_PER_SESSION = 512;
export const MAX_REPLAY_BYTES = 16 * 1024 * 1024;

export interface HubRuntime {
  randomId(bytes: number): string;
  privatePeer(invitation: string, credential: string): string;
  reportReference(key: string, scope: string): string;
  /** The Node relay has timers. The Durable Object drives deadlines through alarms. */
  schedule?: (delay: number, callback: () => void) => () => void;
}

export interface ConnectionState {
  seat?: string;
  strikes: number;
  tokens: number;
  last: number;
}

interface ConnectionOptions {
  invitation?: string;
  scope?: string;
  restored?: ConnectionState;
}

export interface StoredDrawing {
  message: ChatMessage;
  statuses?: [string, ReplayStatus][];
}

export interface SessionSnapshot {
  reportKey: string;
  seats: Omit<Seat, "session" | "socket" | "cancelGrace">[];
  rooms: { seq: number; members: string[] }[];
  safety: [string, { seats: number; blocked: string[]; revision: number }][];
  recentIds: [string, number][];
  /** Oldest first, across all four lounges. */
  drawings: StoredDrawing[];
}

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
    state?: ConnectionState,
  ) {
    this.tokens = state?.tokens ?? burst;
    this.last = state?.last ?? now();
  }
  snapshot() {
    return { tokens: this.tokens, last: this.last };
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
  snapshot(): ConnectionState;
}

/**
 * All PictureChat state lives here: sessions (invite codes) -> 4 rooms -> seats.
 * Live state shared by the Node and Durable Object transports.
 */
export class Hub {
  private sessions = new Map<string, Session>();
  private reportSessionKey: string;
  private byResume = new Map<string, Seat>();
  private seatCount = 0;
  private replayBytes = 0;
  /** Insertion order gives us the oldest buffered message across all sessions. */
  private replayRooms = new Map<ChatMessage, Room>();
  private replayStatuses = new WeakMap<ChatMessage, Map<string, ReplayStatus>>();
  private graceMs: number;
  private now: () => number;
  private opts: Required<Omit<HubOptions, "graceMs" | "now">>;

  constructor(private runtime: HubRuntime, opts: HubOptions = {}) {
    this.reportSessionKey = runtime.randomId(32);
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

  snapshotSession(scope: string): SessionSnapshot | undefined {
    const session = this.sessions.get(scope);
    if (!session) return;
    return {
      reportKey: this.reportSessionKey,
      seats: [...session.seats].map(({ socket, cancelGrace, session, ...seat }) => seat),
      rooms: session.rooms.map(({ seq, seats }) => ({ seq, members: [...seats].map((seat) => seat.member.id) })),
      safety: [...session.safety].map(([peer, state]) => [peer, { ...state, blocked: [...state.blocked] }]),
      recentIds: [...session.recentIds],
      drawings: [...this.replayRooms].filter(([message, room]) => session.rooms[message.room] === room).map(([message]) => {
        const statuses = this.replayStatuses.get(message);
        return { message, statuses: statuses && [...statuses] };
      }),
    };
  }

  restoreSession(scope: string, snapshot: SessionSnapshot) {
    const session = this.session(scope);
    this.reportSessionKey = snapshot.reportKey;
    const members = new Map<string, Seat>();
    for (const state of snapshot.seats) {
      const seat: Seat = { ...state, session, socket: null, cancelGrace: null };
      session.seats.add(seat);
      members.set(seat.member.id, seat);
      this.byResume.set(seat.resume, seat);
      this.seatCount++;
    }
    snapshot.rooms.forEach(({ seq, members: ids }, i) => {
      session.rooms[i].seq = seq;
      session.rooms[i].seats = new Set(ids.map((id) => members.get(id)!));
    });
    session.safety = new Map(snapshot.safety.map(([peer, state]) => [peer, { ...state, blocked: new Set(state.blocked) }]));
    session.recentIds = new Map(snapshot.recentIds);
    for (const { message, statuses } of snapshot.drawings) {
      const room = session.rooms[message.room];
      room.replay.push(message);
      this.replayRooms.set(message, room);
      if (statuses) this.replayStatuses.set(message, new Map(statuses));
      this.replayBytes += this.replaySize(message);
    }
  }

  /** Start the grace period for any socket the runtime could not recover. */
  detachMissingConnections() {
    for (const seat of this.byResume.values()) {
      if (!seat.socket && seat.expiresAt === null) this.disconnect(seat);
    }
  }

  nextExpiry() {
    let earliest = Infinity;
    for (const { expiresAt } of this.byResume.values()) {
      if (expiresAt !== null) earliest = Math.min(earliest, expiresAt);
    }
    return earliest;
  }

  expireSeats(now = this.now()) {
    for (const seat of this.byResume.values()) {
      if (seat.expiresAt !== null && seat.expiresAt <= now) this.evict(seat);
    }
  }

  /** Bind a freshly-connected socket. Returns a handler for its frames and close. */
  connect(socket: Socket, { invitation, scope, restored }: ConnectionOptions = {}): Connection {
    let seat = restored?.seat && scope
      ? [...(this.sessions.get(scope)?.seats ?? [])].find((candidate) => candidate.member.id === restored.seat) ?? null
      : null;
    if (seat) seat.socket = socket;
    let strikes = restored?.strikes ?? 0;
    let closed = false;
    const bucket = new Bucket(this.opts.frameBurst, this.opts.framesPerSecond, this.now, restored);
    let cancelHello = !seat && this.opts.helloTimeoutMs > 0
        ? this.runtime.schedule?.(this.opts.helloTimeoutMs, () => {
            cancelHello = undefined;
            if (!seat && !closed) socket.close(CLOSE.HELLO_TIMEOUT, "hello timeout");
          })
        : undefined;
    const clearHello = () => {
      cancelHello?.();
      cancelHello = undefined;
    };
    const strike = (code: ErrorCode, message: string) => {
      this.err(socket, code, message);
      if (++strikes > this.opts.maxStrikes && !closed) socket.close(CLOSE.POLICY, "too many bad frames");
    };

    const message = (msg: ClientMsg) => {
      if (closed) return;
      if (!seat) {
        if (msg.t !== "hello") return strike("bad_request", "hello first");
        if (invitation !== undefined && msg.session !== invitation) {
          this.err(socket, "bad_request", "invitation mismatch");
          socket.close(CLOSE.POLICY, "invitation mismatch");
          return;
        }
        const s = this.hello(socket, msg, scope ?? msg.session);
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
      snapshot: () => ({ ...bucket.snapshot(), strikes, seat: seat?.socket === socket ? seat.member.id : undefined }),
    };
  }

  private session(code: string): Session {
    let s = this.sessions.get(code);
    if (!s) {
      s = {
        code,
        seats: new Set(),
        safety: new Map(),
        rooms: Array.from({ length: ROOM_COUNT }, () => ({ seats: new Set<Seat>(), seq: 0, replay: [] })),
        recentIds: new Map(),
      };
      this.sessions.set(code, s);
    }
    return s;
  }

  private hello(socket: Socket, msg: Extract<ClientMsg, { t: "hello" }>, scope: string): Seat | null {
    const prior = msg.resume ? this.byResume.get(msg.resume) : undefined;
    const peer = msg.privateSafety && this.runtime.privatePeer(msg.session, msg.privateSafety.credential);
    if (prior && prior.session.code === scope && (!peer || !prior.member.peer || prior.member.peer === peer)) {
      // Reclaim the seat: cancel grace, swap sockets.
      prior.cancelGrace?.();
      prior.cancelGrace = null;
      prior.expiresAt = null;
      const old = prior.socket;
      prior.socket = socket;
      prior.awaitingReplay = prior.room !== null;
      if (old && old !== socket) old.close(CLOSE.REPLACED, "replaced");
      if (peer && !prior.member.peer) {
        this.identify(prior, peer, msg.privateSafety!);
        if (prior.room !== null) this.toRoom(prior.session, prior.room, { t: "member_update", room: prior.room, member: prior.member });
      }
      // A resumed seat receives its current profile in welcome and the roster on join.
      this.profile(prior, msg);
      socket.send({
        t: "welcome",
        you: prior.member,
        resume: prior.resume,
        counts: this.counts(prior.session),
        room: prior.room,
        privateBlocks: peer ? this.privateBlocks(prior) : undefined,
      });
      return prior;
    }
    const existing = this.sessions.get(scope);
    const busy =
      this.seatCount >= this.opts.maxSeats ||
      (!existing && this.sessions.size >= this.opts.maxSessions) ||
      (existing && existing.seats.size >= this.opts.maxSeatsPerSession);
    if (busy) {
      this.err(socket, "busy", "server is full, try again later");
      socket.close(CLOSE.TRY_AGAIN, "busy");
      return null;
    }
    const session = this.session(scope);
    const seat: Seat = {
      member: { id: this.runtime.randomId(9), nickname: msg.nickname, color: msg.color, message: msg.message || undefined },
      resume: this.runtime.randomId(18),
      session,
      room: null,
      joinedAtSeq: 0,
      awaitingReplay: false,
      socket,
      expiresAt: null,
      cancelGrace: null,
      sendTimes: [],
      reportTimes: [],
    };
    if (peer) this.identify(seat, peer, msg.privateSafety!);
    session.seats.add(seat);
    this.seatCount++;
    this.byResume.set(seat.resume, seat);
    socket.send({ t: "welcome", you: seat.member, resume: seat.resume, counts: this.counts(session), room: null,
      privateBlocks: peer ? this.privateBlocks(seat) : undefined });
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
      case "private_block":
        return this.setBlock(seat, msg.peer, msg.blocked);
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
        for (const m of room.replay) {
          if (m.seq <= floor) continue;
          const status = this.replayStatuses.get(m)?.get(seat.member.id);
          if (status === "withheld" || status === "report-only") continue;
          if (!this.canDraw(s, m.from.peer, seat.member.peer)) {
            this.withholdReplay(m, seat.member.id);
            continue;
          }
          if (seat.socket?.send({ t: "message", msg: m }) && status === "missed") {
            this.setReplayStatus(m, seat.member.id, undefined);
          }
        }
        this.trimReplay();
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
    seat.member = { ...seat.member, nickname, color, message };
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
    const { id, nickname, color, peer } = seat.member;
    const chat: ChatMessage = {
      seq: ++room.seq,
      room: seat.room,
      id: msg.id,
      from: { id, nickname, color, ...(peer ? { peer } : {}) },
      w: msg.w,
      h: msg.h,
      data: msg.data,
      ...(msg.description ? { description: msg.description } : {}),
      ts: t,
    };
    s.recentIds.set(msg.id, chat.seq);
    if (s.recentIds.size > RECENT_IDS_PER_SESSION) s.recentIds.delete(s.recentIds.keys().next().value!);
    // Track only exceptions to delivery. Live sends do not allocate receipt entries.
    let statuses: Map<string, ReplayStatus> | undefined;
    const frame: ServerMsg = { t: "message", msg: chat };
    for (const recipient of room.seats) {
      if (!this.canDraw(s, peer, recipient.member.peer)) {
        (statuses ??= new Map()).set(recipient.member.id, "withheld");
      } else if (recipient.awaitingReplay || !recipient.socket?.send(frame)) {
        (statuses ??= new Map()).set(recipient.member.id, "missed");
      }
    }
    if (statuses) this.replayStatuses.set(chat, statuses);
    room.replay.push(chat);
    this.replayRooms.set(chat, room);
    this.replayBytes += this.replaySize(chat);
    if (room.replay.length > ROOM_REPLAY_BUFFER) this.releaseReplay(room.replay.shift()!);
    this.trimReplay();
    seat.socket?.send({ t: "ack", id: msg.id, seq: chat.seq });
  }

  private releaseReplay(msg: ChatMessage) {
    this.replayRooms.delete(msg);
    this.replayBytes -= this.replaySize(msg);
    this.replayStatuses.delete(msg);
  }

  private replaySize(msg: ChatMessage) {
    const statuses = this.replayStatuses.get(msg);
    return (msg.data.length + (msg.description?.length ?? 0)) * 2 + 256 + (msg.from.peer?.length ?? 0) * 2 +
      (statuses ? 128 + statuses.size * 64 : 0);
  }

  private setReplayStatus(msg: ChatMessage, memberId: string, status: ReplayStatus | undefined) {
    const before = this.replaySize(msg);
    const statuses = this.replayStatuses.get(msg) ?? new Map<string, ReplayStatus>();
    if (status) statuses.set(memberId, status);
    else statuses.delete(memberId);
    if (statuses.size) this.replayStatuses.set(msg, statuses);
    else this.replayStatuses.delete(msg);
    this.replayBytes += this.replaySize(msg) - before;
  }

  private withholdReplay(msg: ChatMessage, memberId: string) {
    const status = this.replayStatuses.get(msg)?.get(memberId);
    if (status === "withheld" || status === "report-only") return;
    this.setReplayStatus(msg, memberId, status === "missed" ? "withheld" : "report-only");
  }

  private trimReplay() {
    while (this.replayBytes > this.opts.maxReplayBytes) {
      const [oldest, room] = this.replayRooms.entries().next().value!;
      room.replay.shift();
      this.releaseReplay(oldest);
    }
  }

  private identify(seat: Seat, peer: string, { blocked, revision }: PrivateBlocks) {
    const policies = seat.session.safety;
    const policy = policies.get(peer) ?? { blocked: new Set(blocked.filter((target) => target !== peer)), revision, seats: 0 };
    policy.seats++;
    policies.set(peer, policy);
    seat.member = { ...seat.member, peer };
    if (!seat.session.seats.has(seat)) return;
    // A legacy client can present its existing seat's resume secret on upgrade.
    // Associate only the buffered drawings already authenticated to that seat.
    for (const room of seat.session.rooms) for (const msg of room.replay) {
      if (msg.from.id !== seat.member.id || msg.from.peer) continue;
      msg.from.peer = peer;
      this.replayBytes += peer.length * 2;
    }
    this.trimReplay();
  }

  private privateBlocks(seat: Seat) {
    const policy = seat.session.safety.get(seat.member.peer!);
    return { blocked: [...(policy?.blocked ?? [])], revision: policy?.revision ?? 0 };
  }

  private canDraw(session: Session, author?: string, viewer?: string) {
    return !author || !viewer ||
      (!session.safety.get(author)?.blocked.has(viewer) && !session.safety.get(viewer)?.blocked.has(author));
  }

  private setBlock(seat: Seat, target: string, blocked: boolean) {
    const peer = seat.member.peer;
    const session = seat.session;
    const policy = peer && session.safety.get(peer);
    if (!peer || !policy || peer === target) return this.err(seat.socket, "bad_request", "invalid private preference");
    const changed = policy.blocked.has(target) !== blocked;
    if (changed && policy.revision === Number.MAX_SAFE_INTEGER) return this.err(seat.socket, "bad_request", "private preference limit reached");
    if (changed && blocked) {
      if (policy.blocked.size >= PRIVATE_PREFERENCE_LIMIT) return this.err(seat.socket, "bad_request", "too many private blocks");
      policy.blocked.add(target);
      // Keep withheld replay hidden even after an author leaves or either peer unblocks.
      for (const room of session.rooms) for (const msg of room.replay) {
        const other = msg.from.peer === peer ? target : msg.from.peer === target ? peer : undefined;
        if (!other) continue;
        for (const recipient of room.seats) {
          if (recipient.member.peer !== other || msg.seq <= recipient.joinedAtSeq) continue;
          this.withholdReplay(msg, recipient.member.id);
        }
      }
      this.trimReplay();
    } else if (changed) policy.blocked.delete(target);
    if (changed) policy.revision++;
    const message: ServerMsg = { t: "private_blocks", ...this.privateBlocks(seat) };
    for (const current of session.seats) {
      if (current.member.peer === peer) current.socket?.send(message);
    }
  }

  /**
   * Moderation report. Logged as one line to stdout for an operator to act on;
   * groups reports for one invitation without recording its join code.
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
      const status = msg && this.replayStatuses.get(msg)?.get(seat.member.id);
      if (!msg || status === "missed" || status === "withheld") return this.err(seat.socket, "bad_request", "unknown drawing");
      nickname = msg.from.nickname;
      room = msg.room;
    }
    seat.reportTimes.push(t);
    this.opts.log(
      `[report] ${JSON.stringify({
        at: new Date(t).toISOString(),
        session: `report:${this.runtime.reportReference(this.reportSessionKey, seat.session.code)}`,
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
    seat.cancelGrace?.();
    seat.expiresAt = this.now() + this.graceMs;
    seat.cancelGrace = this.runtime.schedule?.(this.graceMs, () => this.evict(seat)) ?? null;
  }

  private evict(seat: Seat) {
    seat.cancelGrace?.();
    seat.cancelGrace = null;
    seat.expiresAt = null;
    if (seat.socket) return;
    this.leave(seat, false);
    const s = seat.session;
    if (s.seats.delete(seat)) this.seatCount--;
    const peer = seat.member.peer;
    const policy = peer ? s.safety.get(peer) : undefined;
    if (peer && policy && --policy.seats === 0) s.safety.delete(peer);
    this.byResume.delete(seat.resume);
    if (s.seats.size === 0) this.sessions.delete(s.code);
  }

  private err(socket: Socket | null, code: ErrorCode, message: string, id?: string) {
    socket?.send(id === undefined ? { t: "error", code, message } : { t: "error", code, message, id });
  }
}
