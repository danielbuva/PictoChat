import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  COMPOSE_LINE_H,
  COMPOSE_W,
  PROTOCOL_VERSION,
  RATE_LIMIT_MESSAGES,
  RATE_LIMIT_WINDOW_MS,
  ROOM_CAPACITY,
  ROOM_REPLAY_BUFFER,
  createBitmap,
  encodeBitmap,
  type ServerMsg,
} from "@dualscreen/shared";
import { CLOSE, Hub, type HubOptions } from "../../shared/relay/hub";
import { nodeHubCrypto } from "../../shared/relay/nodeCrypto";

const DATA = encodeBitmap(createBitmap(COMPOSE_W, COMPOSE_LINE_H));

class FakeSocket {
  out: ServerMsg[] = [];
  closed: { code?: number; reason?: string } | null = null;
  acceptDrawings = true;
  send(m: ServerMsg) {
    if (this.closed || (m.t === "message" && !this.acceptDrawings)) return false;
    this.out.push(m);
    return true;
  }
  close(code?: number, reason?: string) {
    this.closed = { code, reason };
  }
  of<T extends ServerMsg["t"]>(t: T) {
    return this.out.filter((m) => m.t === t) as Extract<ServerMsg, { t: T }>[];
  }
  last<T extends ServerMsg["t"]>(t: T) {
    const all = this.of(t);
    return all[all.length - 1];
  }
  clear() {
    this.out = [];
  }
}

let clock = 1_000_000;
const logs: string[] = [];
let hub: Hub;

function makeHub(opts: HubOptions = {}) {
  hub = new Hub({
    ...nodeHubCrypto,
    schedule(delay, callback) {
      const timer = setTimeout(callback, delay);
      return () => clearTimeout(timer);
    },
  }, { graceMs: 1000, now: () => clock, helloTimeoutMs: 0, log: (l) => logs.push(l), ...opts });
  return hub;
}

/** A connected client driven through the real frame parser. */
function client(session = "SESS1", nickname = "user", opts: {
  resume?: string; color?: number; message?: string; privateSafety?: { credential: string; blocked: string[] };
} = {}) {
  const sock = new FakeSocket();
  const conn = hub.connect(sock);
  const raw = (o: unknown) => conn.frame(typeof o === "string" ? o : JSON.stringify(o));
  raw({ t: "hello", v: PROTOCOL_VERSION, session, nickname, ...opts, color: opts.color ?? 3 });
  const welcome = sock.last("welcome");
  let n = 0;
  return {
    sock,
    conn,
    raw,
    welcome,
    id: welcome?.you.id,
    join: (room: number, since?: number) => raw({ t: "join", room, since }),
    leave: () => raw({ t: "leave" }),
    send: (id = `msg${String(++n).padStart(6, "0")}${Math.random().toString(36).slice(2, 8)}`) => {
      raw({ t: "send", id, w: COMPOSE_W, h: COMPOSE_LINE_H, data: DATA });
      return id;
    },
    drop: () => conn.close(),
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  clock = 1_000_000;
  logs.length = 0;
  makeHub();
});
afterEach(() => vi.useRealTimers());

it("restores active and resumable seats, replay receipts and rate limits without Node timers", () => {
  const invite = { invitation: "InviteCode", scope: "opaque-room" };
  const makePersistent = () => new Hub(nodeHubCrypto, { now: () => clock, graceMs: 1000 });
  const hello = (nickname: string, resume?: string) => ({
    t: "hello" as const, v: PROTOCOL_VERSION, session: invite.invitation, color: 1, nickname, resume,
  });
  const before = makePersistent();
  const writer = new FakeSocket();
  const reader = new FakeSocket();
  const writing = before.connect(writer, invite);
  const reading = before.connect(reader, invite);
  writing.message(hello("writer"));
  reading.message(hello("reader"));
  writing.message({ t: "join", room: 1 });
  reading.message({ t: "join", room: 1 });
  const token = reader.last("welcome").resume;
  reading.close();
  const drawing = { t: "send" as const, id: "persisted-00", data: DATA, w: COMPOSE_W, h: COMPOSE_LINE_H };
  for (let i = 0; i < RATE_LIMIT_MESSAGES; i++) writing.message({ ...drawing, id: `persisted-0${i}` });
  const saved = structuredClone(before.snapshotSession(invite.scope)!);
  expect(JSON.stringify(saved)).not.toContain(invite.invitation);

  const after = makePersistent();
  after.restoreSession(invite.scope, saved);
  const recoveredWriter = new FakeSocket();
  const restored = after.connect(recoveredWriter, { ...invite, restored: writing.snapshot() });
  after.detachMissingConnections();
  expect(after.nextExpiry()).toBe(clock + 1000);
  expect(recoveredWriter.out).toEqual([]);
  restored.message({ ...drawing, id: "new-drawing" });
  expect(recoveredWriter.last("error").code).toBe("rate_limited");
  restored.message(drawing);
  expect(recoveredWriter.last("ack").seq).toBe(1);
  expect(recoveredWriter.of("message")).toHaveLength(0);

  const wrong = new FakeSocket();
  after.connect(wrong, invite).message({ ...hello("stranger"), session: "invitecode" });
  expect(wrong.closed?.code).toBe(CLOSE.POLICY);
  expect(wrong.of("welcome")).toHaveLength(0);
  const returnedReader = new FakeSocket();
  const resumed = after.connect(returnedReader, invite);
  resumed.message(hello("reader", token));
  resumed.message({ t: "join", room: 1, since: 0 });
  expect(returnedReader.last("welcome").you.id).toBe(reader.last("welcome").you.id);
  expect(returnedReader.of("message")).toHaveLength(RATE_LIMIT_MESSAGES);
  expect(after.nextExpiry()).toBe(Infinity);
  expect(recoveredWriter.of("member_join")).toHaveLength(0);

  restored.close();
  resumed.close();
  after.expireSeats(clock + 1000);
  expect(after.stats()).toEqual({ sessions: 0, seats: 0, replayBytes: 0 });
  expect(after.snapshotSession(invite.scope)).toBeUndefined();
  expect(vi.getTimerCount()).toBe(0);
});

describe("private invitation safety", () => {
  const identity = (digit: string, blocked: string[] = []) => ({ privateSafety: { credential: digit.repeat(64), blocked } });

  it("keeps the seat and resume capability separate from the invitation identity", () => {
    const first = client("ROOM123", "first", identity("a"));
    const other = client("ROOM123", "other", identity("b"));
    const legacy = client("ROOM123", "legacy");
    first.join(0);
    other.join(0);
    legacy.join(0);
    const peer = first.welcome.you.peer;
    expect(peer).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(legacy.welcome.privateBlocks).toBeUndefined();
    expect(legacy.welcome.you.peer).toBeUndefined();
    expect(JSON.stringify(other.sock.out)).not.toContain("a".repeat(64));
    expect(legacy.sock.last("joined")?.members).toContainEqual(expect.objectContaining({ id: first.id, peer }));

    const mismatch = client("ROOM123", "mismatch", { ...identity("b"), resume: first.welcome.resume });
    expect(mismatch.id).not.toBe(first.id);
    expect(first.sock.closed).toBeNull();
    const resumed = client("ROOM123", "again", { ...identity("a"), resume: first.welcome.resume });
    expect(resumed.id).toBe(first.id);
    expect(resumed.welcome.you.peer).toBe(peer);
    resumed.drop();
    vi.advanceTimersByTime(1_001);
    const fresh = client("ROOM123", "new seat", identity("a"));
    expect(fresh.id).not.toBe(first.id);
    expect(fresh.welcome.you.peer).toBe(peer);
    const isolated = client("OTHER123", "separate", identity("a"));
    expect(isolated.welcome.you.peer).not.toBe(peer);
  });

  it("blocks in both directions across every room, keeps replay private, and restores future delivery", () => {
    const a = client("ROOM123", "a", identity("a"));
    const b = client("ROOM123", "b", identity("b"));
    const witness = client("ROOM123", "witness");
    const target = b.welcome.you.peer!;
    a.raw({ t: "private_block", peer: target, blocked: true });
    expect(a.sock.last("private_blocks")).toMatchObject({ blocked: [target], revision: 1 });
    expect(b.sock.of("private_blocks")).toEqual([]);
    for (let room = 0; room < 4; room++) {
      a.join(room);
      b.join(room);
      witness.join(room);
      a.sock.clear();
      b.sock.clear();
      witness.sock.clear();
      const sentA = a.send();
      const sentB = b.send();
      expect(a.sock.of("message").map(({ msg }) => msg.id)).toEqual([sentA]);
      expect(b.sock.of("message").map(({ msg }) => msg.id)).toEqual([sentB]);
      expect(witness.sock.of("message").map(({ msg }) => msg.id)).toEqual([sentA, sentB]);
    }

    a.drop();
    const withheld = b.send();
    const secondTab = client("ROOM123", "same tab", identity("a"));
    expect(secondTab.welcome.privateBlocks).toEqual({ blocked: [target], revision: 1 });
    secondTab.raw({ t: "private_block", peer: target, blocked: false });
    expect(secondTab.sock.last("private_blocks")).toMatchObject({ blocked: [], revision: 2 });
    const allowed = b.send();
    const resumed = client("ROOM123", "a", { ...identity("a"), resume: a.welcome.resume });
    resumed.join(3, 2);
    expect(resumed.sock.of("message").map(({ msg }) => msg.id)).toEqual([allowed]);
    resumed.raw({ t: "report", member: b.id, seq: 3 });
    expect(resumed.sock.last("error")?.code).toBe("bad_request");
    expect(logs).toEqual([]);
    expect(resumed.sock.of("message").some(({ msg }) => msg.id === withheld)).toBe(false);
    expect(resumed.send()).toBe(b.sock.last("message")?.msg.id);
  });

  it("applies a block to buffered drawings from an authenticated legacy-seat upgrade", () => {
    const viewer = client("ROOM123", "viewer", identity("a"));
    const legacy = client("ROOM123", "legacy");
    const knownAlias = client("ROOM123", "same guest", identity("b")).welcome.you.peer;
    viewer.join(0);
    legacy.join(0);
    viewer.raw({ t: "private_block", peer: knownAlias, blocked: true });
    viewer.drop();
    legacy.send();
    const upgraded = client("ROOM123", "legacy", { ...identity("b"), resume: legacy.welcome.resume });
    expect(upgraded.id).toBe(legacy.id);
    const resumed = client("ROOM123", "viewer", { ...identity("a"), resume: viewer.welcome.resume });
    resumed.join(0, 0);
    expect(resumed.sock.of("message")).toEqual([]);
    resumed.raw({ t: "private_block", peer: knownAlias, blocked: false });
    resumed.join(0, 0);
    resumed.raw({ t: "report", member: upgraded.id, seq: 1 });
    expect(resumed.sock.of("message")).toEqual([]);
    expect(resumed.sock.last("error")).toMatchObject({ code: "bad_request", message: "unknown drawing" });
  });

  it("keeps delivered drawings reportable and withheld drawings unknown across block and unblock", () => {
    const viewer = client("ROOM123", "viewer", identity("a"));
    const author = client("ROOM123", "author", identity("b"));
    const peer = author.welcome.you.peer;
    viewer.join(0);
    author.join(0);
    author.send();
    expect(viewer.sock.last("message")?.msg.seq).toBe(1);

    viewer.drop();
    author.send();
    const resumed = client("ROOM123", "viewer", { ...identity("a"), resume: viewer.welcome.resume });
    author.send();
    resumed.raw({ t: "private_block", peer, blocked: true });
    author.send();

    resumed.raw({ t: "report", member: author.id, seq: 1 });
    expect(resumed.sock.of("reported")).toEqual([{ t: "reported", member: author.id }]);
    expect(JSON.parse(logs[0].slice("[report] ".length))).toMatchObject({ seq: 1 });
    resumed.join(0, 1);
    resumed.raw({ t: "report", member: author.id, seq: 2 });
    expect(resumed.sock.last("error")).toMatchObject({ code: "bad_request", message: "unknown drawing" });

    resumed.raw({ t: "private_block", peer, blocked: false });
    resumed.join(0, 0);
    expect(resumed.sock.of("message")).toEqual([]);
    for (const seq of [2, 3, 4]) resumed.raw({ t: "report", member: author.id, seq });
    expect(resumed.sock.of("error")).toHaveLength(4);
    expect(logs).toHaveLength(1);
  });

  it("accounts private replay metadata without retaining a room or policy after its seats expire", () => {
    const a = client("ROOM123", "a", identity("a"));
    const b = client("ROOM123", "b", identity("b"));
    a.join(0);
    b.join(0);
    b.send();
    const before = hub.stats().replayBytes;
    a.raw({ t: "private_block", peer: b.welcome.you.peer, blocked: true });
    expect(hub.stats().replayBytes).toBeGreaterThan(before);
    a.drop();
    b.drop();
    vi.advanceTimersByTime(1_001);
    expect(hub.stats()).toMatchObject({ sessions: 0, seats: 0, replayBytes: 0 });
  });
});

describe("hello / welcome", () => {
  it("requires hello first", () => {
    const sock = new FakeSocket();
    const conn = hub.connect(sock);
    conn.frame(JSON.stringify({ t: "join", room: 0 }));
    expect(sock.last("error")?.code).toBe("bad_request");
    expect(hub.stats().seats).toBe(0);
  });

  it("assigns an id and resume token and reports counts", () => {
    const a = client();
    expect(a.welcome.you).toMatchObject({ nickname: "user", color: 3 });
    expect(a.welcome.resume).toMatch(/^[A-Za-z0-9_-]{20,}$/);
    expect(a.welcome.counts).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    expect(a.welcome.room).toBeNull();
    expect(hub.stats()).toEqual({ sessions: 1, seats: 1, replayBytes: 0 });
  });

  it("closes sockets that never say hello", () => {
    makeHub({ helloTimeoutMs: 500 });
    const sock = new FakeSocket();
    hub.connect(sock);
    vi.advanceTimersByTime(499);
    expect(sock.closed).toBeNull();
    vi.advanceTimersByTime(1);
    expect(sock.closed?.code).toBe(CLOSE.HELLO_TIMEOUT);
  });

  it("does not close a greeted socket on hello timeout", () => {
    makeHub({ helloTimeoutMs: 500 });
    const a = client();
    vi.advanceTimersByTime(1000);
    expect(a.sock.closed).toBeNull();
  });
});

describe("rooms and presence", () => {
  it("enforces capacity 16: the 17th gets `full`", () => {
    const members = Array.from({ length: ROOM_CAPACITY }, (_, i) => client("SESS1", "m" + i));
    for (const m of members) m.join(0);
    for (const m of members) expect(m.sock.last("joined")?.room).toBe(0);
    const late = client("SESS1", "late");
    late.join(0);
    expect(late.sock.last("full")).toEqual({ t: "full", room: 0 });
    expect(late.sock.of("joined")).toHaveLength(0);
    expect(late.sock.last("counts")?.counts ?? late.welcome.counts).toEqual([16, 0, 0, 0, 0, 0, 0, 0]);
    // Another room is still open.
    late.join(1);
    expect(late.sock.last("joined")?.room).toBe(1);
  });

  it("broadcasts counts to everyone in the session (including the lobby)", () => {
    const a = client();
    const b = client();
    a.join(2);
    expect(b.sock.last("counts")?.counts).toEqual([0, 0, 1, 0, 0, 0, 0, 0]);
    b.join(2);
    expect(a.sock.last("counts")?.counts).toEqual([0, 0, 2, 0, 0, 0, 0, 0]);
    a.leave();
    expect(b.sock.last("counts")?.counts).toEqual([0, 0, 1, 0, 0, 0, 0, 0]);
  });

  it("sends join/leave notices to the room only", () => {
    const a = client("SESS1", "alice");
    const b = client("SESS1", "bob");
    const c = client("SESS1", "carol");
    a.join(0);
    c.join(1);
    b.join(0);
    expect(a.sock.last("member_join")?.member.nickname).toBe("bob");
    expect(c.sock.of("member_join")).toHaveLength(0);
    expect(b.sock.last("joined")?.members.map((m) => m.nickname).sort()).toEqual(["alice", "bob"]);
    b.leave();
    expect(a.sock.last("member_leave")?.member.nickname).toBe("bob");
    expect(b.sock.last("left")).toEqual({ t: "left", room: 0 });
    expect(c.sock.of("member_leave")).toHaveLength(0);
  });

  it("switching rooms leaves the old room first", () => {
    const a = client("SESS1", "alice");
    const b = client("SESS1", "bob");
    a.join(0);
    b.join(0);
    b.join(3);
    expect(a.sock.last("member_leave")?.member.nickname).toBe("bob");
    expect(a.sock.last("counts")?.counts).toEqual([1, 0, 0, 1, 0, 0, 0, 0]);
    expect(b.sock.of("left")).toHaveLength(0); // a switch, not a leave
  });

  it("isolates rooms and sessions", () => {
    const a = client("SESS1", "a");
    const b = client("SESS1", "b");
    const other = client("OTHER", "o");
    a.join(0);
    b.join(1);
    other.join(0);
    b.sock.clear();
    other.sock.clear();
    a.send();
    expect(a.sock.of("message")).toHaveLength(1);
    expect(b.sock.of("message")).toHaveLength(0);
    expect(other.sock.of("message")).toHaveLength(0);
    expect(other.sock.of("counts")).toHaveLength(0);
    expect(other.welcome.counts).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
  });
});

describe("messages", () => {
  it("assigns strictly increasing seq per room and delivers in order to all", () => {
    const a = client();
    const b = client();
    a.join(0);
    b.join(0);
    a.send();
    b.send();
    a.send();
    const seqA = a.sock.of("message").map((m) => m.msg.seq);
    const seqB = b.sock.of("message").map((m) => m.msg.seq);
    expect(seqA).toEqual([1, 2, 3]);
    expect(seqB).toEqual(seqA);
    expect(a.sock.of("ack").map((x) => x.seq)).toEqual([1, 3]);
  });

  it("re-acks a duplicate id without rebroadcasting", () => {
    const a = client();
    const b = client();
    a.join(0);
    b.join(0);
    const id = a.send();
    a.send(id);
    expect(b.sock.of("message")).toHaveLength(1);
    expect(a.sock.of("ack")).toEqual([
      { t: "ack", id, seq: 1 },
      { t: "ack", id, seq: 1 },
    ]);
  });

  it("de-dupes a retry that arrives from a new seat (resume failed)", () => {
    const a = client();
    const b = client();
    a.join(0);
    b.join(0);
    const id = a.send();
    a.drop();
    vi.advanceTimersByTime(2000); // seat evicted
    const a2 = client(); // no resume token
    a2.join(0);
    a2.send(id);
    expect(b.sock.of("message")).toHaveLength(1);
    expect(a2.sock.last("ack")).toEqual({ t: "ack", id, seq: 1 });
  });

  it("rejects sends outside a room", () => {
    const a = client();
    const id = a.send();
    expect(a.sock.last("error")).toMatchObject({ code: "not_in_room", id });
  });

  it("rate limits sends per seat and recovers after the window", () => {
    const a = client();
    a.join(0);
    for (let i = 0; i < RATE_LIMIT_MESSAGES; i++) a.send();
    const id = a.send();
    expect(a.sock.last("error")).toMatchObject({ code: "rate_limited", id });
    expect(a.sock.of("message")).toHaveLength(RATE_LIMIT_MESSAGES);
    clock += RATE_LIMIT_WINDOW_MS;
    a.send();
    expect(a.sock.of("message")).toHaveLength(RATE_LIMIT_MESSAGES + 1);
  });

  it("stamps the sender's current profile on messages", () => {
    const a = client();
    a.join(0);
    a.raw({ t: "profile", nickname: "renamed", color: 9 });
    a.send();
    expect(a.sock.last("message")?.msg.from).toMatchObject({ nickname: "renamed", color: 9 });
  });
});

describe("resume", () => {
  it("keeps the seat within grace and replays missed messages", () => {
    const a = client("SESS1", "alice");
    const b = client("SESS1", "bob");
    a.join(1);
    b.join(1);
    b.send();
    const lastSeen = a.sock.last("message")!.msg.seq;
    a.drop();
    b.raw({ t: "send", id: "described-drawing", w: COMPOSE_W, h: COMPOSE_LINE_H, data: DATA, description: "A mountain" });
    b.send();
    vi.advanceTimersByTime(900); // still within grace (1000)
    const a2 = client("SESS1", "alice", { resume: a.welcome.resume });
    expect(a2.welcome.you.id).toBe(a.id);
    expect(a2.welcome.room).toBe(1);
    a2.join(1, lastSeen);
    expect(a2.sock.last("joined")?.seq).toBe(3);
    expect(a2.sock.of("message").map((m) => m.msg.seq)).toEqual([2, 3]);
    expect(a2.sock.of("message")[0].msg).toMatchObject({ data: DATA, description: "A mountain" });
    expect(a2.sock.of("message")[1].msg).not.toHaveProperty("description");
    // Nobody saw a leave/join for alice.
    expect(b.sock.of("member_leave")).toHaveLength(0);
    expect(b.sock.of("member_join")).toHaveLength(0);
    vi.advanceTimersByTime(5000);
    expect(b.sock.of("member_leave")).toHaveLength(0); // grace timer was cancelled
  });

  it("only replays messages from the seat's current membership", () => {
    const a = client();
    const b = client();
    b.join(0);
    b.send();
    a.join(0, 0);
    b.send();
    a.leave();
    b.send();
    a.join(0, 0);
    a.drop();
    b.send();
    const resumed = client("SESS1", "user", { resume: a.welcome.resume });
    resumed.join(0, 0);
    expect(resumed.sock.of("message").map(({ msg }) => msg.seq)).toEqual([4]);
  });

  it("completes replay before delivering live messages to a replacement socket", () => {
    const a = client();
    const b = client();
    a.join(0);
    b.join(0);
    b.send();
    a.drop();
    b.send();
    const resumed = client("SESS1", "user", { resume: a.welcome.resume });
    b.send();
    expect(resumed.sock.of("message")).toHaveLength(0);
    resumed.join(0, 1);
    b.send();
    expect(resumed.sock.of("message").map(({ msg }) => msg.seq)).toEqual([2, 3, 4]);
  });

  it("evicts the oldest replay globally when the byte budget fills", () => {
    makeHub({ maxReplayBytes: (DATA.length * 2 + 256) * 2 });
    const a = client("SESS1");
    const b = client("SESS2");
    a.join(0);
    b.join(0);
    a.send();
    b.send();
    a.send();
    a.sock.clear();
    b.sock.clear();
    a.join(0, 0);
    b.join(0, 0);
    expect(a.sock.of("message").map(({ msg }) => msg.seq)).toEqual([2]);
    expect(b.sock.of("message").map(({ msg }) => msg.seq)).toEqual([1]);
  });

  it("charges missed delivery against the global replay cap and releases it on successful replay", () => {
    const drawingBytes = DATA.length * 2 + 256;
    makeHub({ maxReplayBytes: drawingBytes * 2 });
    const a = client();
    const b = client();
    a.join(0);
    b.join(0);
    b.send();
    expect(hub.stats().replayBytes).toBe(drawingBytes);
    a.drop();
    b.send();
    expect(hub.stats().replayBytes).toBe(drawingBytes + 128 + 64);

    const resumed = client("SESS1", "user", { resume: a.welcome.resume });
    resumed.join(0, 0);
    expect(resumed.sock.of("message").map(({ msg }) => msg.seq)).toEqual([2]);
    expect(hub.stats().replayBytes).toBe(drawingBytes);
  });

  it("releases replay space when the last resumable seat in a room is evicted", () => {
    makeHub({ maxReplayBytes: (DATA.length * 2 + 256) * 2 });
    const a = client();
    const b = client();
    a.join(0);
    b.join(1);
    b.send();
    a.send();
    a.drop();
    vi.advanceTimersByTime(1000);
    expect(hub.stats().replayBytes).toBe(DATA.length * 2 + 256);
    b.send();
    b.sock.clear();
    b.join(1, 0);
    expect(b.sock.of("message").map(({ msg }) => msg.seq)).toEqual([1, 2]);
    expect(hub.stats()).toHaveProperty("replayBytes", (DATA.length * 2 + 256) * 2);
  });

  it("replays at most the ring buffer", () => {
    const a = client();
    const b = client();
    a.join(0);
    b.join(0);
    a.drop();
    for (let i = 0; i < ROOM_REPLAY_BUFFER + 10; i++) {
      clock += RATE_LIMIT_WINDOW_MS; // stay under the rate limit
      b.send();
    }
    const a2 = client("SESS1", "user", { resume: a.welcome.resume });
    a2.join(0, 0);
    const seqs = a2.sock.of("message").map((m) => m.msg.seq);
    expect(seqs).toHaveLength(ROOM_REPLAY_BUFFER);
    expect(seqs[0]).toBe(11);
  });

  it("evicts after grace and emits member_leave + counts", () => {
    const a = client("SESS1", "alice");
    const b = client("SESS1", "bob");
    a.join(0);
    b.join(0);
    a.drop();
    vi.advanceTimersByTime(999);
    expect(b.sock.of("member_leave")).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(b.sock.last("member_leave")?.member.nickname).toBe("alice");
    expect(b.sock.last("counts")?.counts).toEqual([1, 0, 0, 0, 0, 0, 0, 0]);
    // The old resume token no longer works: a new seat is issued.
    const a2 = client("SESS1", "alice", { resume: a.welcome.resume });
    expect(a2.welcome.you.id).not.toBe(a.id);
    expect(a2.welcome.room).toBeNull();
  });

  it("ignores a resume token from another session", () => {
    const a = client("SESS1");
    const x = client("SESS2", "user", { resume: a.welcome.resume });
    expect(x.welcome.you.id).not.toBe(a.id);
  });

  it("a second connection with the same token replaces the first (duplicated tab)", () => {
    const a = client();
    a.join(0);
    const a2 = client("SESS1", "user", { resume: a.welcome.resume });
    expect(a.sock.closed?.code).toBe(CLOSE.REPLACED);
    expect(a2.welcome.you.id).toBe(a.id);
    // Late frames from the replaced socket are ignored...
    a.leave();
    expect(hub.stats().seats).toBe(1);
    a2.sock.clear();
    a2.join(0);
    expect(a2.sock.last("joined")?.room).toBe(0);
    // ...and its close does not start the grace timer for the live seat.
    a.drop();
    vi.advanceTimersByTime(5000);
    expect(hub.stats().seats).toBe(1);
  });

  it("applies a changed profile on resume", () => {
    const a = client("SESS1", "alice");
    const b = client("SESS1", "bob");
    a.join(0);
    b.join(0);
    a.drop();
    client("SESS1", "alicia", { resume: a.welcome.resume, color: 5 });
    expect(b.sock.last("member_update")?.member).toMatchObject({ id: a.id, nickname: "alicia", color: 5 });
  });

  it("frees empty sessions entirely", () => {
    const a = client("SS1");
    const b = client("SS2");
    a.join(0);
    a.send();
    a.drop();
    b.drop();
    vi.advanceTimersByTime(1000);
    expect(hub.stats()).toEqual({ sessions: 0, seats: 0, replayBytes: 0 });
  });
});

describe("profile updates", () => {
  it("shares a personal message with the room through join, profile update, and resume", () => {
    const a = client("SESS1", "alice", { message: "  はじめまして  " });
    const b = client("SESS1", "bob");
    const c = client("SESS1", "carol");
    b.join(0);
    c.join(1);
    a.join(0);
    expect(a.welcome.you.message).toBe("はじめまして");
    expect(a.sock.last("joined")?.members).toContainEqual(a.welcome.you);
    expect(b.sock.last("member_join")?.member).toEqual(a.welcome.you);

    a.raw({ t: "profile", nickname: "alice", color: 3, message: "こんにちは" });
    expect(b.sock.of("member_update")).toHaveLength(1);
    expect(b.sock.last("member_update")?.member.message).toBe("こんにちは");
    expect(c.sock.of("member_update")).toHaveLength(0);
    a.send();
    expect(b.sock.last("message")?.msg.from).not.toHaveProperty("message");

    a.drop();
    const resumed = client("SESS1", "alice", { resume: a.welcome.resume, message: "updated offline" });
    expect(resumed.welcome.you.message).toBe("updated offline");
    resumed.join(0);
    expect(resumed.sock.last("joined")?.members).toContainEqual(resumed.welcome.you);
    expect(b.sock.last("member_update")?.member.message).toBe("updated offline");

    resumed.raw({ t: "profile", nickname: "alice", color: 3, message: "" });
    expect(b.sock.last("member_update")?.member.message ?? "").toBe("");
  });

  it("preserves a public message when a legacy hello or profile omits it", () => {
    const a = client("SESS1", "alice", { message: "hello" });
    const b = client("SESS1", "bob");
    a.join(0);
    b.join(0);
    a.drop();

    const resumed = client("SESS1", "alice", { resume: a.welcome.resume, color: 4 });
    expect(resumed.welcome.you).toMatchObject({ id: a.id, color: 4, message: "hello" });
    resumed.join(0);
    resumed.raw({ t: "profile", nickname: "alice", color: 5 });
    expect(b.sock.last("member_update")?.member).toMatchObject({ color: 5, message: "hello" });
    resumed.raw({ t: "profile", nickname: "alice", color: 5, message: "" });
    expect(b.sock.last("member_update")?.member.message).toBeUndefined();
  });

  it("announces birthdays on a fresh join only", () => {
    const a = client("SESS1", "alice");
    const b = client("SESS1", "bob");
    a.join(0);
    b.raw({ t: "join", room: 0, birthday: true });
    expect(b.sock.last("joined")?.birthday).toBe(true);
    expect(a.sock.last("member_join")?.birthday).toBe(true);

    b.drop();
    const resumed = client("SESS1", "bob", { resume: b.welcome.resume });
    resumed.raw({ t: "join", room: 0, birthday: true });
    expect(resumed.sock.last("joined")?.birthday).toBeUndefined();
    expect(a.sock.of("member_join")).toHaveLength(1);
  });

  it("broadcasts member_update to the room only, and skips no-op updates", () => {
    const a = client("SESS1", "alice");
    const b = client("SESS1", "bob");
    const c = client("SESS1", "carol");
    a.join(0);
    b.join(0);
    c.join(1);
    a.raw({ t: "profile", nickname: "ally", color: 7 });
    expect(b.sock.last("member_update")?.member).toMatchObject({ nickname: "ally", color: 7 });
    expect(c.sock.of("member_update")).toHaveLength(0);
    a.raw({ t: "profile", nickname: "ally", color: 7 });
    expect(b.sock.of("member_update")).toHaveLength(1);
  });
});

describe("abuse protection", () => {
  it("closes a connection after too many invalid frames", () => {
    makeHub({ maxStrikes: 3 });
    const a = client();
    for (let i = 0; i < 3; i++) a.raw("garbage");
    expect(a.sock.closed).toBeNull();
    expect(a.sock.of("error")).toHaveLength(3);
    a.raw("{}");
    expect(a.sock.closed?.code).toBe(CLOSE.POLICY);
  });

  it("treats binary frames as invalid", () => {
    const a = client();
    a.conn.frame(null);
    expect(a.sock.last("error")?.code).toBe("bad_request");
  });

  it("invalid frames from one client do not affect others", () => {
    makeHub({ maxStrikes: 2 });
    const a = client();
    const b = client();
    a.join(0);
    b.join(0);
    for (let i = 0; i < 5; i++) b.raw('{"t":"send","id":"x","w":1,"h":1,"data":"!"}');
    expect(b.sock.closed?.code).toBe(CLOSE.POLICY);
    a.send();
    expect(a.sock.of("message")).toHaveLength(1);
    expect(a.sock.of("error")).toHaveLength(0);
  });

  it("throttles frame floods (e.g. join/leave spam)", () => {
    makeHub({ frameBurst: 10, framesPerSecond: 1, maxStrikes: 100 });
    const a = client(); // hello used 1 token
    for (let i = 0; i < 20; i++) a.raw({ t: "ping", n: i });
    expect(a.sock.of("pong")).toHaveLength(9);
    expect(a.sock.of("error").every((e) => e.code === "rate_limited")).toBe(true);
    clock += 3000;
    a.raw({ t: "ping", n: 99 });
    expect(a.sock.last("pong")?.n).toBe(99);
  });

  it("enforces global seat and session caps with `busy`", () => {
    makeHub({ maxSeats: 2, maxSessions: 1 });
    client("SS1");
    const other = client("SS2");
    expect(other.welcome).toBeUndefined();
    expect(other.sock.last("error")?.code).toBe("busy");
    expect(other.sock.closed?.code).toBe(CLOSE.TRY_AGAIN);
    client("SS1");
    const third = client("SS1");
    expect(third.sock.last("error")?.code).toBe("busy");
    expect(hub.stats()).toEqual({ sessions: 1, seats: 2, replayBytes: 0 });
  });

  it("caps seats per session", () => {
    makeHub({ maxSeatsPerSession: 3 });
    for (let i = 0; i < 3; i++) client("SS1");
    expect(client("SS1").sock.last("error")?.code).toBe("busy");
    expect(client("SS2").welcome).toBeDefined();
  });

  it("a resume is always allowed even at capacity", () => {
    makeHub({ maxSeats: 1 });
    const a = client("SS1");
    a.drop();
    const a2 = client("SS1", "user", { resume: a.welcome.resume });
    expect(a2.welcome?.you.id).toBe(a.id);
  });
});

describe("reports", () => {
  it("logs the reporting metadata and acknowledges without recording join or guest credentials", () => {
    const invite = "PrivateInviteForReport";
    const reporterCredential = "a".repeat(64);
    const authorCredential = "b".repeat(64);
    const a = client(invite, "alice", { privateSafety: { credential: reporterCredential, blocked: [] } });
    const b = client(invite, "mallory", { privateSafety: { credential: authorCredential, blocked: [] } });
    a.join(0);
    b.join(0);
    b.send();
    a.raw({ t: "report", member: b.id, seq: 1 });
    expect(a.sock.last("reported")).toEqual({ t: "reported", member: b.id });
    expect(logs).toHaveLength(1);
    const line = JSON.parse(logs[0].replace(/^\[report\] /, ""));
    expect(line).toMatchObject({
      session: expect.stringMatching(/^report:[A-Za-z0-9_-]{43}$/), room: 0, reported: b.id, nickname: "mallory", seq: 1, reporter: a.id,
    });
    expect(Object.keys(line).sort()).toEqual(["at", "nickname", "reported", "reporter", "room", "seq", "session"]);
    for (const value of [invite, reporterCredential, authorCredential, a.welcome.resume, b.welcome.resume,
      a.welcome.you.peer!, b.welcome.you.peer!, DATA]) {
      expect(logs[0]).not.toContain(value);
    }
  });

  it("groups reports by invitation throughout one relay lifetime", () => {
    const report = (invite: string) => {
      const a = client(invite, "alice");
      const b = client(invite, "mallory");
      a.raw({ t: "report", member: b.id });
      a.drop();
      b.drop();
      vi.advanceTimersByTime(2000);
      expect(hub.stats().sessions).toBe(0);
      return JSON.parse(logs.at(-1)!.slice("[report] ".length)).session;
    };
    const reference = report("INVITE1");
    expect(report("INVITE1")).toBe(reference);
    expect(report("INVITE2")).not.toBe(reference);
    makeHub();
    expect(report("INVITE1")).not.toBe(reference);
  });

  it("reports the drawing's room and original author profile after a move", () => {
    const a = client("SESS1", "alice");
    const b = client("SESS1", "original");
    a.join(0);
    b.join(0);
    b.send();
    b.join(1);
    b.raw({ t: "profile", nickname: "renamed", color: 2 });
    b.send();
    b.send();
    a.raw({ t: "report", member: b.id, seq: 1 });
    a.raw({ t: "report", member: b.id, seq: 2 });
    expect(logs.map((line) => JSON.parse(line.slice("[report] ".length)))).toEqual([
      expect.objectContaining({ room: 0, seq: 1, nickname: "original", reported: b.id }),
    ]);
    expect(a.sock.last("error")?.code).toBe("bad_request");
  });

  it("can report the author of a buffered message after they left", () => {
    const a = client();
    const b = client("SESS1", "gone");
    a.join(0);
    b.join(0);
    b.send();
    b.drop();
    vi.advanceTimersByTime(2000);
    a.raw({ t: "report", member: b.id, seq: 1 });
    expect(a.sock.last("reported")).toBeDefined();
  });

  it("rejects drawing reports before replay and for cursor-skipped frames", () => {
    const viewer = client();
    const author = client();
    viewer.join(0);
    author.join(0);
    viewer.drop();
    author.send();
    const resumed = client("SESS1", "user", { resume: viewer.welcome.resume });
    author.send();
    resumed.raw({ t: "report", member: author.id, seq: 2 });
    expect(resumed.sock.last("error")).toMatchObject({ code: "bad_request", message: "unknown drawing" });
    resumed.join(0, 1);
    expect(resumed.sock.of("message").map(({ msg }) => msg.seq)).toEqual([2]);

    resumed.raw({ t: "report", member: author.id, seq: 1 });
    resumed.raw({ t: "report", member: author.id, seq: 2 });
    expect(resumed.sock.of("error")).toHaveLength(2);
    expect(resumed.sock.of("reported")).toEqual([{ t: "reported", member: author.id }]);
    expect(logs).toHaveLength(1);
    expect(JSON.parse(logs[0].slice("[report] ".length))).toMatchObject({ seq: 2 });
  });

  it("requires an accepted socket send before treating a drawing as reportable", () => {
    const viewer = client();
    const author = client();
    viewer.join(0);
    author.join(0);
    viewer.sock.acceptDrawings = false;
    author.send();
    viewer.raw({ t: "report", member: author.id, seq: 1 });
    viewer.join(0, 0);
    viewer.raw({ t: "report", member: author.id, seq: 1 });
    expect(viewer.sock.of("error")).toHaveLength(2);
    expect(logs).toHaveLength(0);

    viewer.sock.acceptDrawings = true;
    viewer.join(0, 0);
    viewer.raw({ t: "report", member: author.id, seq: 1 });
    expect(viewer.sock.last("reported")).toEqual({ t: "reported", member: author.id });
    expect(logs).toHaveLength(1);
  });

  it("rejects unknown members, self-reports and other sessions' members", () => {
    const a = client("SESS1");
    const x = client("SESS2");
    a.raw({ t: "report", member: "nobody123" });
    a.raw({ t: "report", member: a.id });
    a.raw({ t: "report", member: x.id });
    expect(a.sock.of("error")).toHaveLength(3);
    expect(logs).toHaveLength(0);
  });

  it("is rate limited", () => {
    makeHub({ reportsPerMinute: 2 });
    const a = client();
    const b = client();
    for (let i = 0; i < 4; i++) a.raw({ t: "report", member: b.id });
    expect(logs).toHaveLength(2);
    expect(a.sock.last("error")?.code).toBe("rate_limited");
    clock += 60_000;
    a.raw({ t: "report", member: b.id });
    expect(logs).toHaveLength(3);
  });
});
