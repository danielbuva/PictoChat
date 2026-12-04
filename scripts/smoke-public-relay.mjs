import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join as joinPath } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import { ConvexHttpClient } from "convex/browser";
import { makeFunctionReference } from "convex/server";
import WebSocket from "ws";

const settings = Object.fromEntries(readFileSync(".env.local", "utf8").split(/\r?\n/)
  .filter((line) => /^[A-Z_]+=/.test(line)).map((line) => line.split("=", 2)));
const deploymentOverrides = /^\s*(?:export\s+)?CONVEX_(?:DEPLOY_KEY|SELF_HOSTED_URL|SELF_HOSTED_ADMIN_KEY)\s*=/m;
for (const file of [".env.local", ".env"]) {
  assert(!existsSync(file) || !deploymentOverrides.test(readFileSync(file, "utf8")), "Remove non-anonymous deployment overrides from the disposable checkout");
}
assert.equal(settings.CONVEX_DEPLOYMENT, "anonymous:anonymous-agent", "Run against a disposable anonymous Convex deployment");
const cloudPort = Number(process.env.PUBLIC_RELAY_SMOKE_CONVEX_PORT ?? 3220);
const sitePort = Number(process.env.PUBLIC_RELAY_SMOKE_SITE_PORT ?? 3221);
assert.equal(new URL(settings.CONVEX_URL).origin, `http://127.0.0.1:${cloudPort}`);
assert.equal(new URL(settings.CONVEX_SITE_URL).origin, `http://127.0.0.1:${sitePort}`);

const cleanEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("CONVEX_")));
const convex = fileURLToPath(new URL("../node_modules/convex/bin/main.js", import.meta.url));
const admin = (...args) => execFileSync(process.execPath, [convex, ...args], {
  env: { ...cleanEnv, CONVEX_AGENT_MODE: "anonymous" }, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
}).trim();
const operator = (name, args) => JSON.parse(admin("run", name, JSON.stringify(args)) || "null");
const gate = (enabled) => operator("moderation:setEnabled", { enabled });
const secret = randomBytes(32).toString("hex");
const port = Number(process.env.PUBLIC_RELAY_SMOKE_PORT ?? 9008);
assert(Number.isInteger(port) && port > 1024 && port <= 65535, "Choose an unprivileged local port");
const portCheck = createServer();
await new Promise((resolve, reject) => {
  portCheck.once("error", reject);
  portCheck.listen(port, "127.0.0.1", () => portCheck.close(resolve));
});
const origin = `http://127.0.0.1:${port}`;
const client = new ConvexHttpClient(settings.CONVEX_URL);
const api = makeFunctionReference;
const sockets = new Set();
const room = "public:lobby";
const drawing = { w: 228, h: 16, data: Buffer.from([...Array.from({ length: 14 }, () => [255, 0]).flat(), 77, 0, 1, 1]).toString("base64") };

function peer(n, path = "/ws/public", includeOrigin = true, source = n) {
  const headers = { "X-Forwarded-For": `192.0.2.${source}` };
  const socket = new WebSocket(origin.replace("http", "ws") + path, { ...(includeOrigin && { origin }), headers });
  socket.on("error", () => {});
  sockets.add(socket);
  socket.on("close", () => sockets.delete(socket));
  const inbox = [];
  socket.on("message", (raw) => inbox.push(JSON.parse(raw)));
  const wait = async (type, match = () => true) => {
    const deadline = Date.now() + 14_000;
    while (Date.now() < deadline) {
      const index = inbox.findIndex((frame) => frame.t === type && match(frame));
      if (index >= 0) return inbox.splice(index, 1)[0];
      if (socket.readyState === socket.CLOSED) break;
      await sleep(15);
    }
    throw new Error(`Socket ${n} did not receive ${type}`);
  };
  const ready = new Promise((resolve, reject) => socket.once("open", resolve).once("error", reject));
  const send = (frame) => socket.send(JSON.stringify(frame));
  return { socket, ready, send, wait, inbox };
}

async function join(n, credential, source = n) {
  const p = peer(n, "/ws/public", true, source);
  await p.ready;
  p.send({ t: "hello", v: 1, room, nickname: `Peer ${n}`, color: n, rulesVersion: 1, credential });
  const welcome = await p.wait("welcome");
  const snapshot = await p.wait("snapshot");
  return { ...p, welcome, snapshot };
}

let server;
try {
  admin("env", "set", "PICTOCHAT_PUBLIC_ROOMS", "true");
  const directory = mkdtempSync(joinPath(tmpdir(), "pictochat-relay-smoke-"));
  try {
    const secretFile = joinPath(directory, "relay-secret");
    writeFileSync(secretFile, secret, { mode: 0o600 });
    admin("env", "set", "PICTOCHAT_RELAY_SECRET", "--from-file", secretFile);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
  gate(false);

  server = spawn(process.execPath, ["server/dist/main.js"], {
    env: {
      ...cleanEnv,
      PORT: String(port),
      CONVEX_SITE_URL: settings.CONVEX_SITE_URL,
      PICTOCHAT_PUBLIC_RELAY: "true",
      PICTOCHAT_RELAY_SECRET: secret,
      PICTOCHAT_COHORT_KEY: randomBytes(32).toString("hex"),
      TRUST_PROXY: "1",
      ALLOWED_ORIGINS: origin,
    },
    stdio: ["ignore", "ignore", "inherit"],
  });
  for (let attempt = 0; ; attempt++) {
    assert(server.exitCode === null, "Relay process exited");
    if (await fetch(origin + "/health").then((res) => res.ok, () => false)) break;
    assert(attempt < 60, "Relay health endpoint unavailable");
    await sleep(50);
  }

  await assert.rejects(peer(1, "/ws/public", false).ready, /403/);
  const privatePeer = peer(1, "/ws");
  await privatePeer.ready;
  privatePeer.send({ t: "hello", v: 1, session: "PRIVATE", nickname: "Private", color: 0 });
  await privatePeer.wait("welcome");
  const disabled = peer(1);
  await disabled.ready;
  disabled.send({ t: "hello", v: 1, room, nickname: "Public", color: 0, rulesVersion: 1 });
  await disabled.wait("error", (frame) => frame.code === "disabled");

  gate(true);
  const forged = peer(1);
  await forged.ready;
  forged.send({ t: "hello", v: 1, room, nickname: "Forged", color: 0, rulesVersion: 1, credential: randomBytes(32).toString("hex") });
  await forged.wait("error", (frame) => frame.code === "invalid_credential");

  const [author, first, second, third] = await Promise.all([1, 2, 3, 4].map((n) => join(n)));
  const shared = await join(5, undefined, 1);
  author.send({ t: "send", id: "first-ink", ...drawing });
  const firstAck = await author.wait("ack");
  first.send({ t: "send", id: "second-ink", ...drawing });
  const secondAck = await first.wait("ack");
  for (const witness of [second, third]) {
    assert.equal((await witness.wait("drawing")).drawingId, firstAck.drawingId);
    assert.equal((await witness.wait("drawing")).drawingId, secondAck.drawingId);
  }
  author.send({ t: "send", id: "first-ink", ...drawing });
  assert.equal((await author.wait("ack")).drawingId, firstAck.drawingId);

  for (const witness of [first, second, third]) {
    const { credential, lease } = witness.welcome;
    await client.mutation(api("publicRooms:report"), {
      credential, lease, targetGuestId: author.welcome.member.guestId, drawingId: firstAck.drawingId, reason: "unsafe_content",
    });
  }
  const hidden = (frame) => frame.drawings.every(({ drawingId }) => drawingId !== firstAck.drawingId);
  await first.wait("snapshot", hidden);
  author.send({ t: "send", id: "held-ink", ...drawing });
  await author.wait("error", (frame) => frame.code === "held");
  const cases = operator("moderation:queue", { status: "open", paginationOpts: { cursor: null, numItems: 50 } });
  const record = cases.page.find(({ targetGuestId }) => targetGuestId === author.welcome.member.guestId);
  assert.equal(record?.held, true);
  operator("moderation:review", { caseId: record.caseId, decision: "restore" });
  await first.wait("snapshot", (frame) => !hidden(frame));

  await client.mutation(api("publicRooms:setPreference"), {
    credential: first.welcome.credential, targetGuestId: author.welcome.member.guestId, muted: false, blocked: true,
  });
  await first.wait("snapshot", hidden);
  const rejoined = await join(2, first.welcome.credential);
  assert.equal(rejoined.welcome.member.guestId, first.welcome.member.guestId);
  assert.notEqual(rejoined.welcome.lease, first.welcome.lease);
  assert.deepEqual(rejoined.snapshot.drawings.map(({ drawingId }) => drawingId), [secondAck.drawingId]);

  author.send({ t: "send", id: "kept-ink", ...drawing });
  const keptAck = await author.wait("ack");
  await third.wait("drawing", ({ drawingId }) => drawingId === keptAck.drawingId);
  operator("moderation:removeDrawing", { caseId: record.caseId, drawingId: firstAck.drawingId });
  await third.wait("snapshot", (frame) => hidden(frame) && frame.drawings.some(({ drawingId }) => drawingId === keptAck.drawingId));
  author.send({ t: "send", id: "first-ink", ...drawing });
  await author.wait("error", (frame) => frame.code === "drawing_removed");

  await client.mutation(api("publicRooms:report"), {
    credential: second.welcome.credential, lease: second.welcome.lease,
    targetGuestId: author.welcome.member.guestId, reason: "spam",
  });
  const laterCases = operator("moderation:queue", { status: "open", paginationOpts: { cursor: null, numItems: 50 } });
  const suspension = laterCases.page.find(({ targetGuestId }) => targetGuestId === author.welcome.member.guestId);
  const kicked = once(author.socket, "close", { signal: AbortSignal.timeout(14_000) });
  operator("moderation:review", { caseId: suspension.caseId, decision: "suspend" });
  const [, [closeCode]] = await Promise.all([author.wait("error", (frame) => frame.code === "suspended"), kicked]);
  assert.equal(closeCode, 1008);
  await third.wait("snapshot", ({ drawings }) => drawings.every(({ drawingId }) => drawingId !== keptAck.drawingId));
  await third.wait("presence", ({ members }) => members.every(({ guestId }) => guestId !== author.welcome.member.guestId));
  operator("moderation:applyEnrollmentCooldown", { caseId: suspension.caseId });
  const cooldown = operator("moderation:enrollmentCooldown", { caseId: suspension.caseId });
  assert.equal(cooldown.until - cooldown.startedAt, 900_000);
  assert(!Object.hasOwn(cooldown, "cohort"));

  const fresh = peer(6, "/ws/public", true, 1);
  await fresh.ready;
  fresh.send({ t: "hello", v: 1, room, nickname: "Fresh", color: 6, rulesVersion: 1 });
  await fresh.wait("error", (frame) => frame.code === "enrollment_cooldown");

  const sharedReturn = await join(5, shared.welcome.credential, 1);
  assert.equal(sharedReturn.welcome.member.guestId, shared.welcome.member.guestId);
  sharedReturn.send({ t: "send", id: "shared-ink", ...drawing });
  const sharedAck = await sharedReturn.wait("ack");
  await third.wait("drawing", ({ drawingId }) => drawingId === sharedAck.drawingId);
  privatePeer.send({ t: "ping", n: 41 });
  assert.equal((await privatePeer.wait("pong")).n, 41);

  operator("moderation:reverseEnrollmentCooldown", { caseId: suspension.caseId, reason: "review_corrected" });
  await join(6, undefined, 1);
  const denied = peer(1);
  await denied.ready;
  denied.send({ t: "hello", v: 1, room, nickname: "Peer 1", color: 1, rulesVersion: 1, credential: author.welcome.credential });
  await denied.wait("error", (frame) => frame.code === "suspended");
  operator("moderation:reverseSuspension", { caseId: suspension.caseId, reason: "review_corrected" });
  const returned = await join(1, author.welcome.credential);
  assert.equal(returned.welcome.member.guestId, author.welcome.member.guestId);
  assert.notEqual(returned.welcome.lease, author.welcome.lease);
  assert(hidden(returned.snapshot));
  returned.send({ t: "send", id: "returned-ink", ...drawing });
  const returnAck = await returned.wait("ack");
  await third.wait("drawing", ({ drawingId }) => drawingId === returnAck.drawingId);

  gate(false);
  await rejoined.wait("error", (frame) => frame.code === "disabled");
  privatePeer.send({ t: "ping", n: 42 });
  assert.equal((await privatePeer.wait("pong")).n, 42);
  console.log("Public relay smoke passed: gates, private isolation, drawing removal, suspension, cohort cooldown, shared-network reconnect and reversal.");
} finally {
  for (const socket of sockets) socket.terminate();
  if (server) server.kill("SIGTERM");
  gate(false);
  admin("env", "remove", "PICTOCHAT_RELAY_SECRET");
  admin("env", "remove", "PICTOCHAT_PUBLIC_ROOMS");
}
