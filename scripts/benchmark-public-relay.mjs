import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import WebSocket from "ws";

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    peers: { type: "string", default: "16" },
    "idle-ms": { type: "string", default: "65000" },
    "payload-bytes": { type: "string", default: "1192" },
    revision: { type: "string" },
  },
});
assert.equal(positionals.length, 1, "Usage: node scripts/benchmark-public-relay.mjs <loopback-origin> [--peers=16 --idle-ms=65000 --payload-bytes=1192 --revision=SHA]");
const origin = new URL(positionals[0]);
assert(["http:", "https:"].includes(origin.protocol) && ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname) &&
  origin.pathname === "/" && !origin.username && !origin.password && !origin.search && !origin.hash,
"Use a dedicated loopback public Worker fixture origin");

function integer(name, min, max) {
  const result = Number(values[name]);
  assert(Number.isSafeInteger(result) && result >= min && result <= max, `Invalid ${name}`);
  return result;
}

const peerCount = integer("peers", 2, 16);
const idleMs = integer("idle-ms", 31_000, 120_000);
const payloadBytes = integer("payload-bytes", 196, 8192);
const room = "public:lobby";
const url = new URL("/ws/public", origin);
url.protocol = origin.protocol === "https:" ? "wss:" : "ws:";

function inkFixture(bytes) {
  const w = 228;
  const h = 80;
  // A strip of alternating original pixels followed by background runs gives a bounded synthetic payload.
  const pixels = Uint8Array.from({ length: w * h }, (_, index) => index < Math.floor(bytes * 3 / 8) - 72 ? index % 2 : 0);
  const runs = [];
  for (let index = 0; index < pixels.length;) {
    const ink = pixels[index];
    let length = 1;
    while (length < 255 && pixels[index + length] === ink) length++;
    runs.push(length, ink);
    index += length;
  }
  const data = Buffer.from(runs).toString("base64");
  assert(data.length <= bytes && data.length >= bytes - 64, "Unexpected fixture payload size");
  return { w, h, data };
}

const ink = inkFixture(payloadBytes);
const peers = [];
const latencies = { admission: [], acknowledgement: [], recipient: [], fullFanout: [] };
const traffic = { toWorker: {}, fromWorker: {} };
let fail;
let cleaningUp = false;
const failed = new Promise((_, reject) => { fail = reject; });
void failed.catch(() => {});

function waitFor(promise, name, timeoutMs = 8_000) {
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Timed out waiting for ${name}`)), timeoutMs);
  });
  return Promise.race([promise, deadline, failed]).finally(() => clearTimeout(timer));
}

function count(direction, type, bytes) {
  const item = traffic[direction][type] ??= { frames: 0, bytes: 0 };
  item.frames++;
  item.bytes += bytes;
}

function peer(index, rulesVersion) {
  const socket = new WebSocket(url, {
    origin: origin.origin,
    // Each client uses a distinct documentation-only network on the local test Worker.
    headers: { "CF-Connecting-IP": `198.51.100.${index + 1}` },
    handshakeTimeout: 5_000,
    perMessageDeflate: false,
  });
  const welcome = Promise.withResolvers();
  let pong;
  const drawings = new Map();
  const acknowledgements = new Map();
  let guestId;
  const started = performance.now();
  const send = (frame) => {
    const raw = JSON.stringify(frame);
    count("toWorker", frame.t, Buffer.byteLength(raw));
    socket.send(raw);
  };
  socket.once("open", () => send({
    t: "hello", v: 1, room, nickname: `Fixture${index}`, color: index,
    rulesVersion, ageConfirmed: true, turnstileToken: "public-browser-fixture",
  }));
  socket.on("error", (error) => { if (!cleaningUp) fail(error); });
  socket.once("close", (code) => { if (!cleaningUp) fail(new Error(`Fixture socket ${index} closed (${code})`)); });
  socket.on("message", (raw, binary) => {
    try {
      const arrived = performance.now();
      assert(!binary, "Expected a text frame");
      const frame = JSON.parse(raw.toString());
      count("fromWorker", frame.t, raw.length);
      assert(frame.t !== "error", `Public relay rejected fixture frame (${frame.code})`);
      if (frame.t === "welcome") {
        assert.equal(frame.room, room);
        guestId = frame.member.guestId;
        latencies.admission.push(arrived - started);
        welcome.resolve();
      } else if (frame.t === "drawing") {
        assert(frame.drawingId && !drawings.has(frame.drawingId), "Expected a new drawing ID");
        assert.deepEqual(frame.drawing, ink);
        drawings.set(frame.drawingId, { author: frame.author.guestId, arrived });
      } else if (frame.t === "ack") {
        const ack = acknowledgements.get(frame.id);
        assert(ack, "Unexpected acknowledgement");
        acknowledgements.delete(frame.id);
        ack.resolve({ drawingId: frame.drawingId, arrived });
      } else if (frame.t === "pong") {
        assert(pong, "Unexpected keep-alive reply");
        pong.resolve();
        pong = undefined;
      }
    } catch (error) {
      fail(error);
    }
  });
  return {
    socket, drawings, welcome: welcome.promise,
    ping() {
      assert(!pong, "A keep-alive reply is still outstanding");
      pong = Promise.withResolvers();
      send({ t: "ping" });
      return pong.promise;
    },
    get guestId() { return guestId; },
    drawing() {
      const id = randomUUID();
      const ack = Promise.withResolvers();
      acknowledgements.set(id, ack);
      const sent = performance.now();
      send({ t: "send", id, ...ink });
      return ack.promise.then(({ drawingId, arrived }) => {
        latencies.acknowledgement.push(arrived - sent);
        return { drawingId, sent, author: guestId };
      });
    },
  };
}

function percentiles(values) {
  const sorted = [...values].sort((left, right) => left - right);
  const percentile = (n) => Math.round(100 * sorted[Math.ceil(n * sorted.length) - 1]) / 100;
  return { count: sorted.length, p50: percentile(0.50), p95: percentile(0.95), max: percentile(1) };
}

try {
  const response = await fetch(new URL("/api/public-rooms", origin), { redirect: "error", signal: AbortSignal.timeout(5_000) });
  assert(response.ok, "Open the disposable public Worker gate before starting the load check");
  const discovery = await response.json();
  assert(discovery.rooms?.some(({ id }) => id === room));
  assert.equal(discovery.siteKey, "1x00000000000000000000AA", "Use the isolated loopback Turnstile fixture");
  for (let index = 0; index < peerCount; index++) {
    const client = peer(index, discovery.rulesVersion);
    peers.push(client);
    await waitFor(client.welcome, `guest ${index + 1} admission`);
  }
  assert.equal(new Set(peers.map(({ guestId }) => guestId)).size, peerCount);
  // Cover the posting cooldown and, by default, the first lease renewal window.
  const idleUntil = performance.now() + idleMs;
  while (performance.now() < idleUntil) {
    await Promise.race([sleep(Math.min(20_000, idleUntil - performance.now())), failed]);
    await waitFor(Promise.all(peers.map((client) => client.ping())), "keep-alive replies");
  }

  const started = performance.now();
  for (let round = 0; round < 5; round++) {
    const roundStarted = performance.now();
    const drawings = await waitFor(Promise.all(peers.map((client) => client.drawing())), "round acknowledgements", 15_000);
    const deadline = performance.now() + 5_000;
    while (!drawings.every(({ drawingId }) => peers.every((client) => client.drawings.has(drawingId)))) {
      assert(performance.now() < deadline, "A drawing did not reach every peer");
      await Promise.race([sleep(10), failed]);
    }
    for (const { drawingId, sent, author } of drawings) {
      const fanout = peers.map((client) => {
        const received = client.drawings.get(drawingId);
        assert.equal(received.author, author);
        const latency = received.arrived - sent;
        if (client.guestId !== author) latencies.recipient.push(latency);
        return latency;
      });
      latencies.fullFanout.push(Math.max(...fanout));
    }
    if (round < 4) await Promise.race([sleep(Math.max(0, 3_100 - performance.now() + roundStarted)), failed]);
  }

  const drawings = peerCount * 5;
  for (const client of peers) assert.equal(client.drawings.size, drawings);
  console.log(JSON.stringify({
    revision: values.revision ?? null,
    runtime: "loopback Worker and Convex",
    peers: peerCount,
    idleMs,
    elapsedMs: Math.round(performance.now() - started),
    payloadBytesPerDrawing: ink.data.length,
    drawings,
    peerDeliveries: drawings * (peerCount - 1),
    senderEchoes: drawings,
    acknowledgements: drawings,
    latencyMs: Object.fromEntries(Object.entries(latencies).map(([kind, values]) => [kind, percentiles(values)])),
    traffic,
  }, null, 2));
} finally {
  cleaningUp = true;
  for (const { socket } of peers) socket.terminate();
}
