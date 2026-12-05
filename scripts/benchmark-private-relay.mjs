import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { cpus, platform, release } from "node:os";
import { monitorEventLoopDelay, performance } from "node:perf_hooks";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import WebSocket from "ws";

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    rooms: { type: "string", default: "32" },
    peers: { type: "string", default: "4" },
    rounds: { type: "string", default: "16" },
    "interval-ms": { type: "string", default: "750" },
    keepalive: { type: "string", default: "json" },
    revision: { type: "string" },
    "server-pid": { type: "string" },
    "verify-hibernation": { type: "boolean", default: false },
    "idle-ms": { type: "string", default: "15000" },
  },
});
assert.equal(positionals.length, 1, "Usage: node scripts/benchmark-private-relay.mjs <loopback-http-origin> [--rooms=32 --peers=4 --rounds=16 --interval-ms=750 --keepalive=json|fixed --revision=SHA --server-pid=PID --verify-hibernation --idle-ms=15000]");
const origin = new URL(positionals[0]);
assert(["http:", "https:"].includes(origin.protocol) && ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname) &&
  origin.pathname === "/" && !origin.username && !origin.password && !origin.search && !origin.hash,
"Use a dedicated loopback fixture origin");

function integer(name, min, max) {
  const value = Number(values[name]);
  assert(Number.isSafeInteger(value) && value >= min && value <= max, name + " must be between " + min + " and " + max);
  return value;
}
const groupCount = integer("rooms", 1, 128);
const groupSize = integer("peers", 2, 15);
const rounds = integer("rounds", 1, 120);
const intervalMs = integer("interval-ms", 250, 10_000);
const serverPid = values["server-pid"] === undefined ? undefined : integer("server-pid", 1, 2 ** 31 - 1);
const keepalive = values.keepalive;
const verifyHibernation = values["verify-hibernation"];
const idleMs = integer("idle-ms", 12_000, 60_000);
assert(["json", "fixed"].includes(keepalive), "Use --keepalive=json for Node or --keepalive=fixed for the Worker");
assert(!verifyHibernation || keepalive === "fixed", "Hibernation verification requires the Worker's fixed keepalive");
const windowMs = 10_000;
const senderCap = 6;
assert(Math.min(Math.ceil(rounds / groupSize), Math.ceil(windowMs / (intervalMs * groupSize))) <= senderCap,
  "This schedule can exceed six drawings per sender per ten seconds");

const tally = () => ({ inFrames: 0, inBytes: 0, outFrames: 0, outBytes: 0, incoming: {}, outgoing: {} });
const traffic = { setup: tally(), drawings: tally(), keepalive: tally() };
let phase = "setup";
function count(direction, type, bytes) {
  const t = traffic[phase];
  const [frames, size, types] = direction === "in" ? ["inFrames", "inBytes", "incoming"] : ["outFrames", "outBytes", "outgoing"];
  t[frames]++;
  t[size] += bytes;
  const entry = t[types][type] ??= { frames: 0, bytes: 0 };
  entry.frames++;
  entry.bytes += bytes;
}

function drawingFixture() {
  const w = 228;
  const h = 80;
  // Short, separated strokes across five lines create the same bytes on every run.
  const pixels = Uint8Array.from({ length: w * h }, (_, index) => {
    const x = index % w;
    const y = Math.floor(index / w);
    return x >= 24 && x <= 208 && y % 16 < 7 && (x + 2 * y) % 19 < 3 ? 1 + y % 6 : 0;
  });
  const runs = [];
  for (let index = 0; index < pixels.length;) {
    const ink = pixels[index];
    let length = 1;
    while (length < 255 && pixels[index + length] === ink) length++;
    runs.push(length, ink);
    index += length;
  }
  return { w, h, data: Buffer.from(runs).toString("base64"), encodedBytes: runs.length };
}

const fixture = drawingFixture();
function group(size, kind) {
  const code = randomBytes(8).toString("hex");
  return { code, size, kind, peers: [] };
}

let fail;
const failed = new Promise((_, reject) => { fail = reject; });
void failed.catch(() => {});
let cleaningUp = false;
const sockets = new Set();
const pending = new Map();
const measurements = { small: samples(), full: samples() };
function samples() {
  return { deliveries: [], echoes: [], acknowledgements: [], completeFanout: [] };
}
function withDeadline(work, label, timeoutMs = 12_000) {
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error("Timed out waiting for " + label)), timeoutMs);
  });
  return Promise.race([work, failed, deadline]).finally(() => clearTimeout(timer));
}

function makePeer(room, index) {
  const device = randomBytes(16).toString("hex");
  const url = new URL("/ws", origin);
  url.protocol = origin.protocol === "https:" ? "wss:" : "ws:";
  url.searchParams.set("room", room.code);
  url.searchParams.set("device", device);
  const socket = new WebSocket(url, { origin: origin.origin, handshakeTimeout: 8_000, perMessageDeflate: false });
  sockets.add(socket);
  const ready = once(socket, "open");
  let waiting;
  let member;
  let recentSends = [];
  const peer = { socket, index, get member() { return member; }, sendDrawing, exchange, connect };
  socket.on("close", (code) => {
    sockets.delete(socket);
    if (!cleaningUp) fail(new Error("Fixture socket closed with code " + code));
  });
  socket.on("error", (error) => { if (!cleaningUp) fail(error); });
  socket.on("message", (raw, binary) => {
    const arrived = performance.now();
    try {
      assert(!binary, "Expected a text protocol frame");
      const text = raw.toString();
      const frame = text === "pc-pong" ? { t: "pc-pong" } : JSON.parse(text);
      count("in", frame.t, raw.length);
      assert(frame.t !== "error", "Relay rejected a benchmark frame: " + frame.code);
      if (frame.t === "message" || frame.t === "ack") observe(room, peer, frame, arrived);
      if (waiting?.match(frame)) {
        const listener = waiting;
        waiting = undefined;
        listener.resolve({ frame, arrived });
      }
    } catch (error) {
      fail(error);
    }
  });

  function send(frame, type) {
    count("out", type, Buffer.byteLength(frame));
    socket.send(frame);
  }
  function exchange(frame, match) {
    assert(!waiting, "Only one exchange may wait on a peer");
    return new Promise((resolve) => {
      waiting = { match, resolve };
      send(typeof frame === "string" ? frame : JSON.stringify(frame), typeof frame === "string" ? frame : frame.t);
    });
  }
  async function connect() {
    await ready;
    const { frame: welcome } = await exchange({
      t: "hello", v: 1, session: room.code, nickname: "Fixture" + index, color: index % 16,
      privateSafety: { credential: randomBytes(32).toString("hex"), blocked: [], revision: 0 },
    }, ({ t }) => t === "welcome");
    assert(welcome.you?.id && welcome.you.peer && welcome.room === null, "Expected a fresh private seat");
    member = welcome.you.id;
    const { frame: joined } = await exchange({ t: "join", room: 0 }, ({ t }) => t === "joined" || t === "full");
    assert(joined.t === "joined" && joined.room === 0 && joined.members.some(({ id }) => id === member), "Expected a real room join");
    return joined.members.length;
  }
  function sendDrawing(id, done) {
    const { w, h, data } = fixture;
    const raw = JSON.stringify({ t: "send", id, w, h, data });
    const start = performance.now();
    recentSends = recentSends.filter((at) => start - at < windowMs);
    assert(recentSends.length < senderCap, "Actual schedule exceeded the sender limit");
    recentSends.push(start);
    pending.set(id, { id, room, sender: peer, start, done, delivered: new Set(), acked: false });
    send(raw, "send");
    return recentSends.length;
  }
  return peer;
}

function observe(room, peer, frame, arrived) {
  const chat = frame.msg;
  const item = pending.get(chat?.id ?? frame.id);
  assert(item && item.room === room, "Unknown drawing or cross-room delivery");
  const seq = chat?.seq ?? frame.seq;
  assert(Number.isSafeInteger(seq) && seq > 0 && (item.seq === undefined || seq === item.seq), "Invalid drawing sequence");
  item.seq = seq;
  const elapsed = arrived - item.start;
  const m = measurements[room.kind];
  if (frame.t === "ack") {
    assert(peer === item.sender && !item.acked, "Unexpected acknowledgement");
    item.acked = true;
    m.acknowledgements.push(elapsed);
  } else {
    assert(chat.room === 0 && chat.from.id === item.sender.member && chat.w === fixture.w &&
      chat.h === fixture.h && chat.data === fixture.data && !item.delivered.has(peer), "Incorrect or repeated drawing delivery");
    item.delivered.add(peer);
    if (peer === item.sender) m.echoes.push(elapsed);
    else m.deliveries.push(elapsed);
    if (item.delivered.size === room.size) m.completeFanout.push(elapsed);
  }
  if (item.acked && item.delivered.size === room.size) {
    pending.delete(item.id);
    item.done(item.seq);
  }
}

const round = (value, digits = 3) => Number(value.toFixed(digits));
function percentiles(values) {
  const sorted = [...values].sort((a, b) => a - b);
  assert(sorted.length > 0, "Expected latency samples");
  const pick = (p) => round(sorted[Math.ceil(sorted.length * p) - 1]);
  return { count: sorted.length, p50: pick(0.5), p95: pick(0.95), p99: pick(0.99), max: pick(1) };
}
function processCounters(pid) {
  if (pid === undefined) return;
  const output = execFileSync("ps", ["-p", String(pid), "-o", "time=,rss="], { encoding: "utf8" }).trim();
  const [time, rss] = output.split(/\s+/);
  const [days, clock] = time.includes("-") ? time.split("-") : ["0", time];
  const seconds = clock.split(":").reduce((total, part) => total * 60 + Number(part), 0) + Number(days) * 86_400;
  assert(Number.isFinite(seconds) && Number.isFinite(Number(rss)), "Unexpected ps output");
  return { cpuMs: Math.round(seconds * 1000), rssKiB: Number(rss) };
}

function openRooms(groups) {
  return withDeadline(Promise.all(groups.map(async (room) => {
    room.peers = Array.from({ length: room.size }, (_, index) => makePeer(room, index));
    const counts = await Promise.all(room.peers.map((peer) => peer.connect()));
    assert.equal(Math.max(...counts), room.size, "Did not observe the expected full roster");
  })), "private room admission");
}

function ping(peer) {
  const start = performance.now();
  return peer.exchange(keepalive === "fixed" ? "pc-ping" : { t: "ping", n: 1 },
    keepalive === "fixed" ? ({ t }) => t === "pc-pong" : ({ t, n }) => t === "pong" && n === 1)
    .then(({ arrived }) => arrived - start);
}

async function measureHibernation() {
  const room = group(2, "small");
  await openRooms([room]);
  const diagnostics = async () => {
    const url = new URL("/__relay/diagnostics", origin);
    url.searchParams.set("room", room.code);
    const response = await fetch(url, { signal: AbortSignal.timeout(5000) });
    assert(response.ok, "Enable local RELAY_DIAGNOSTICS for the test Worker (" + response.status + ")");
    const state = await response.json();
    assert(state.connections === 2 && typeof state.instance === "string" &&
      Number.isSafeInteger(state.constructedAt) && Object.hasOwn(state, "lastFixedPongAt"),
    "Expected constructor identity, open sockets and auto-response timestamps");
    return state;
  };
  const draw = (id) => withDeadline(new Promise((done) => room.peers[0].sendDrawing(id, done)), "post-idle drawing and ACK");
  phase = "drawings";
  const firstSeq = await draw("hibernation-before");
  const before = await diagnostics();
  const idleStart = performance.now();
  await sleep(idleMs);
  const idleElapsed = performance.now() - idleStart;
  phase = "keepalive";
  const replies = await withDeadline(Promise.all(room.peers.map(ping)), "fixed pongs while idle");
  // Leave a gap to distinguish the fixed responses from the real wake event.
  await sleep(100);
  phase = "drawings";
  const secondSeq = await draw("hibernation-after");
  const after = await diagnostics();
  assert.equal(secondSeq, firstSeq + 1, "Drawing sequence was not retained");
  assert.notEqual(after.instance, before.instance, "The idle object was not reconstructed");
  const lastAutoResponse = after.lastFixedPongAt;
  assert(Number.isSafeInteger(lastAutoResponse) && lastAutoResponse > before.constructedAt && after.constructedAt > lastAutoResponse,
    "Expected fixed responses before the replacement object's constructor");
  return {
    target: target(),
    idleMs: round(idleElapsed), socketsBefore: before.connections, socketsAfter: after.connections,
    instanceReplaced: true, lastAutoResponseToConstructorMs: after.constructedAt - lastAutoResponse,
    drawingSequence: [firstSeq, secondSeq], fixedReplyMs: replies.map((value) => round(value)),
  };
}

function target() {
  return { origin: origin.origin, revision: values.revision ?? null, keepalive };
}

async function benchmark() {
  const groups = [...Array.from({ length: groupCount }, () => group(groupSize, "small")), group(16, "full")];
  const start = performance.now();
  await openRooms(groups);
  const setupMs = performance.now() - start;
  const clientBefore = process.cpuUsage();
  const serverBefore = processCounters(serverPid);
  const eventLoopDelay = monitorEventLoopDelay({ resolution: 10 });
  eventLoopDelay.enable();
  phase = "drawings";
  const drawingStartedAt = Date.now();
  const drawingStart = performance.now();
  let maxPerSenderWindow = 0;
  let id = 0;
  for (let tick = 0; tick < rounds; tick++) {
    // Alternate burst order so a full room does not always see the queue tail.
    const burst = tick % 2 === 0 ? groups : [...groups].reverse();
    await withDeadline(Promise.all(burst.map((room) => new Promise((done) => {
      const peer = room.peers[tick % room.size];
      maxPerSenderWindow = Math.max(maxPerSenderWindow, peer.sendDrawing("bench" + (++id).toString(36).padStart(6, "0"), done));
    }))), "acknowledgements and every peer delivery");
    if (tick + 1 < rounds) await sleep(intervalMs);
  }
  const drawingMs = performance.now() - drawingStart;
  const drawingFinishedAt = Date.now();
  eventLoopDelay.disable();
  const client = process.cpuUsage(clientBefore);
  const serverAfter = processCounters(serverPid);
  phase = "keepalive";
  const pings = await withDeadline(Promise.all(groups.flatMap(({ peers }) => peers.map(ping))), "application keep-alives");

  return {
    target: target(),
    machine: { hostOS: platform() + " " + release(), cpu: cpus()[0]?.model, logicalCPUs: cpus().length, node: process.version },
    workload: {
      inviteIds: groups.length, smallRooms: groupCount, smallRoomMembers: groupSize, fullRoomMembers: 16,
      openSockets: sockets.size, rounds, pauseBetweenCompletedRoundsMs: intervalMs, sentDrawings: id,
      senderLimit: { drawings: senderCap, windowMs, maxObserved: maxPerSenderWindow },
      payload: { width: fixture.w, height: fixture.h, encodedBytes: fixture.encodedBytes, base64Bytes: fixture.data.length },
    },
    wallMs: { setup: round(setupMs), drawings: round(drawingMs) },
    drawingEpochMs: { start: drawingStartedAt, end: drawingFinishedAt },
    drawingsPerSecond: round(id / (drawingMs / 1000)),
    latencyMs: {
      small: Object.fromEntries(Object.entries(measurements.small).map(([kind, values]) => [kind, percentiles(values)])),
      full: Object.fromEntries(Object.entries(measurements.full).map(([kind, values]) => [kind, percentiles(values)])),
      keepalive: percentiles(pings),
    },
    applicationTraffic: traffic,
    drawingCPU: {
      clientUserMs: round(client.user / 1000), clientSystemMs: round(client.system / 1000),
      clientEventLoopP95Ms: round(eventLoopDelay.percentile(95) / 1e6),
      service: serverBefore && {
        processCpuMs: serverAfter.cpuMs - serverBefore.cpuMs,
        residentKiBBefore: serverBefore.rssKiB, residentKiBAfter: serverAfter.rssKiB,
      },
    },
  };
}

try {
  const results = verifyHibernation ? await measureHibernation() : await benchmark();
  console.log(JSON.stringify(results, null, 2));
} finally {
  cleaningUp = true;
  for (const socket of sockets) socket.terminate();
}
