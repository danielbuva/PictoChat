import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import { createServer } from "node:net";
import { arch, platform, tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { register } from "tsx/esm/api";
import { convexConnection, relayConnection } from "./connections.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "../..");
const relay = join(repo, "server/dist/main.js");
if (!existsSync(relay)) {
  console.error("Historical Node/Convex probe: build the Node relay at commit b6918f0 (see docs/TRANSPORT_PROBE.md). For the local Worker use scripts/benchmark-private-relay.mjs.");
  process.exit(1);
}

const unregister = register();
const { COMPOSE_W, PROTOCOL_VERSION, createBitmap, encodeBitmap, trimToLines } =
  await import("../../shared/src/index.ts");
unregister();

const backendVersion = "precompiled-2026-11-30-e48d3c8";
const port = Number(process.env.TRANSPORT_PROBE_PORT ?? 33170);
const convexUrl = `http://127.0.0.1:${port}`;
const relayUrl = `http://127.0.0.1:${port + 2}`;
const quick = process.argv.includes("--quick");

function scribble() {
  const bitmap = createBitmap();
  for (let x = 0; x <= 120; x++) {
    const y = 6 + Math.round((20 - Math.abs(x % 40 - 20)) * 1.3);
    const offset = y * COMPOSE_W + 42 + x;
    bitmap.px[offset] = bitmap.px[offset + 1] = 1;
  }
  const trimmed = trimToLines(bitmap);
  return { w: trimmed.w, h: trimmed.h, data: encodeBitmap(trimmed) };
}

const ink = scribble();
const newDrawing = () => ({ id: randomUUID(), ...ink });
const newRoom = () => `probe-${randomBytes(6).toString("hex")}`;

async function within(promise, label, timeoutMs = 10_000) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`Timed out waiting for ${label}`)), timeoutMs);
    })]);
  } finally {
    clearTimeout(timer);
  }
}

async function until(condition, label) {
  const deadline = performance.now() + 10_000;
  while (!condition() && performance.now() < deadline) await sleep(10);
  assert(condition(), `Timed out waiting for ${label}`);
}

async function freePort(port) {
  const socket = createServer().listen(port, "127.0.0.1");
  await once(socket, "listening");
  await new Promise((resolve, reject) => socket.close((error) => error ? reject(error) : resolve()));
}

function start(children, cwd, args, env, marker) {
  const child = spawn(process.execPath, args, { cwd, env, detached: true, stdio: ["ignore", "pipe", "pipe"] });
  children.push(child);
  const ready = Promise.withResolvers();
  let output = "";
  const consume = (chunk) => {
    process.stderr.write(chunk);
    output = (output + chunk.toString()).slice(-4000);
    if (output.includes("[ERROR]") || output.includes("TypeScript typecheck via `tsc` failed")) {
      ready.reject(new Error("Backend startup failed. See the process output above."));
    }
    if (output.includes(marker)) ready.resolve();
  };
  child.stdout.on("data", consume);
  child.stderr.on("data", consume);
  child.on("error", ready.reject);
  child.once("exit", (code, signal) => ready.reject(new Error(`${basename(args[0])} exited with ${code ?? signal}`)));
  return within(ready.promise, marker, 120_000);
}

async function stop(child) {
  if (!child.pid) return;
  const exited = child.exitCode !== null || child.signalCode !== null ? Promise.resolve() : once(child, "exit");
  try {
    process.kill(-child.pid, "SIGTERM");
  } catch (error) {
    if (error.code !== "ESRCH") throw error;
  }
  await within(exited, "backend process cleanup", 6000);
}

async function startConvex(scratch, children) {
  const project = join(scratch, "scripts/transport-probe");
  await mkdir(project, { recursive: true });
  await mkdir(join(scratch, "shared"));
  await mkdir(join(scratch, "home"));
  await Promise.all([
    cp(join(here, "package.json"), join(project, "package.json")),
    cp(join(here, "convex"), join(project, "convex"), {
      recursive: true, filter: (file) => basename(file) !== "_generated",
    }),
    cp(join(repo, "shared/src"), join(scratch, "shared/src"), { recursive: true }),
    symlink(join(here, "node_modules"), join(project, "node_modules"), "dir"),
  ]);
  await start(children, project, [
    "--import", join(here, "local-convex.mjs"), join(here, "node_modules/convex/bin/main.js"), "dev",
    "--local-cloud-port", String(port), "--local-site-port", String(port + 1),
    "--local-backend-version", backendVersion, "--typecheck", "enable", "--tail-logs", "disable",
  ], { PATH: process.env.PATH, HOME: join(scratch, "home"), CONVEX_AGENT_MODE: "anonymous" }, "Convex functions ready!");
  const { api } = await import(pathToFileURL(join(project, "convex/_generated/api.js")));
  return (seat, receive) => convexConnection(convexUrl, api, seat, receive);
}

async function verifyRecovery(connect) {
  const room = newRoom();
  const writer = [];
  const reader = [];
  const one = connect({ room, seat: 0 }, (drawing) => writer.push(drawing));
  const two = connect({ room, seat: 1 }, (drawing) => reader.push(drawing));
  let resumed;
  try {
    const [, identity] = await within(Promise.all([one.ready, two.ready]), "participants to connect");
    const a = newDrawing();
    const b = newDrawing();
    const seqs = await within(Promise.all([one.append(a), two.append(b)]), "concurrent appends");
    assert.deepEqual([...seqs].sort(), [1, 2]);
    await until(() => writer.length >= 2 && reader.length >= 2, "initial fanout");
    await two.close();

    const c = newDrawing();
    const d = newDrawing();
    assert.equal(await within(one.append(c), "first offline append"), 3);
    assert.equal(await within(one.append(d), "second offline append"), 4);
    resumed = connect({ room, seat: 1, resume: { ...identity, since: 2 } }, (drawing) => reader.push(drawing));
    assert.deepEqual(await within(resumed.ready, "resumed connection"), identity);
    await until(() => reader.length >= 4, "replay after rejoining");
    assert.equal(await within(one.append(c), "duplicate append"), 3);
    const e = newDrawing();
    assert.equal(await within(one.append(e), "append after replay and retry"), 5);
    await until(() => writer.length >= 5 && reader.length >= 5, "fanout after replay and retry");
    const ids = seqs[0] === 1 ? [a.id, b.id] : [b.id, a.id];
    ids.push(c.id, d.id, e.id);
    for (const stream of [writer, reader]) {
      assert.deepEqual(stream.map(({ seq }) => seq), [1, 2, 3, 4, 5]);
      assert.deepEqual(stream.map(({ id }) => id), ids);
    }
    return { concurrentWrites: 2, replayed: 2, duplicateAckSeq: 3, finalSeq: 5, relaySeatResumed: identity !== null };
  } finally {
    await Promise.all([one.close(), two.close(), resumed?.close()]);
  }
}

function percentiles(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (p) => Number(sorted[Math.ceil(sorted.length * p) - 1].toFixed(3));
  return { n: sorted.length, p50: at(0.5), p95: at(0.95) };
}

async function profile(connect, { roomCount, seats, messages, spacingMs }) {
  const pending = new Map();
  const failures = [];
  const rooms = Array.from({ length: roomCount }, () => {
    const room = newRoom();
    const clients = Array.from({ length: seats }, (_, seat) => {
      let previousSeq = 0;
      return connect({ room, seat }, ({ id, seq, w, h, data }, at) => {
        const sent = pending.get(id);
        try {
          assert(sent?.room === room, "Unexpected room or drawing");
          assert(!sent.deliveries.has(seat), "Drawing delivered twice to one participant");
          assert.equal(seq, previousSeq + 1, "Sequence gap or out-of-order delivery");
          assert.deepEqual({ w, h, data }, ink);
          previousSeq = seq;
          sent.deliveries.set(seat, { latency: at - sent.at, seq });
        } catch (error) {
          failures.push(error);
        }
      });
    });
    return { room, clients };
  });
  const allClients = rooms.flatMap(({ clients }) => clients);
  try {
    await within(Promise.all(allClients.map(({ ready }) => ready)), "all participants to connect", 30_000);
    const startAt = performance.now();
    const acks = [];
    for (let index = 0; index < messages; index++) {
      const delay = startAt + index * spacingMs - performance.now();
      if (delay > 0) await sleep(delay);
      if (failures.length) throw failures[0];
      const drawing = newDrawing();
      const { room, clients } = rooms[index % roomCount];
      const sender = Math.floor(index / roomCount) % seats;
      const sent = { at: performance.now(), sender, room, deliveries: new Map() };
      pending.set(drawing.id, sent);
      acks.push(clients[sender].append(drawing).then((seq) => { sent.ackSeq = seq; }).catch((error) => { failures.push(error); }));
    }
    await within(Promise.all(acks), "all appends acknowledged");
    await until(() => failures.length || [...pending.values()].every(({ deliveries }) => deliveries.size === seats), "all deliveries");
    if (failures.length) throw failures[0];
    const peers = [];
    const fanouts = [];
    for (const { sender, deliveries, ackSeq } of pending.values()) {
      for (const [seat, { latency, seq }] of deliveries) {
        assert.equal(seq, ackSeq, "Receiver and acknowledgement disagree on sequence");
        if (seat !== sender) peers.push(latency);
      }
      fanouts.push(Math.max(...[...deliveries.values()].map(({ latency }) => latency)));
    }
    return { rooms: roomCount, clients: allClients.length, messages, deliveries: messages * seats, spacingMs,
      peerDeliveryMs: percentiles(peers), completeFanoutMs: percentiles(fanouts) };
  } finally {
    await Promise.all(allClients.map((client) => client.close()));
  }
}

assert(platform() === "darwin" || platform() === "linux", "This probe uses Unix process groups");
assert(Number.isInteger(port) && port >= 1024 && port <= 65533, "Invalid TRANSPORT_PROBE_PORT");
await Promise.all([port, port + 1, port + 2].map(freePort));
const scratch = await mkdtemp(join(tmpdir(), "dualscreen-transport-"));
const children = [];
try {
  const convex = await startConvex(scratch, children);
  // Match the readiness log from the pinned historical relay.
  await start(children, repo, ["--import", join(repo, "scripts/bench/server-metrics.mjs"), relay], {
    PORT: String(port + 2), STATIC_DIR: scratch,
  }, " server on");
  const profiles = [
    { roomCount: 1, seats: 2, messages: quick ? 4 : 24, spacingMs: 900 },
    { roomCount: quick ? 4 : 50, seats: 4, messages: quick ? 8 : 300, spacingMs: 50 },
  ];
  const results = { platform: `${platform()} ${arch()}`, node: process.version, convexBackend: backendVersion,
    payload: { width: ink.w, height: ink.h, base64Bytes: Buffer.byteLength(ink.data) }, transports: {} };
  for (const [name, connect] of Object.entries({
    relay: (seat, receive) => relayConnection(relayUrl, PROTOCOL_VERSION, seat, receive), convex,
  })) {
    console.error(`Checking ${name} ordering, replay and deduplication`);
    const recovery = await verifyRecovery(connect);
    const runs = [];
    for (const options of profiles) {
      console.error(`Measuring ${name} across ${options.roomCount} room(s)`);
      runs.push(await profile(connect, options));
    }
    results.transports[name] = { recovery, profiles: runs };
  }
  console.log(JSON.stringify(results, null, 2));
} finally {
  await Promise.all(children.map(stop));
  await rm(scratch, { recursive: true, force: true });
}
