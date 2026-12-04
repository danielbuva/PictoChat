import assert from "node:assert/strict";
import { execFile, execFileSync, spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { cpSync, existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { ConvexHttpClient } from "convex/browser";
import { makeFunctionReference } from "convex/server";

const repo = fileURLToPath(new URL("../", import.meta.url));
const cli = ["--import", join(repo, "scripts/transport-probe/local-convex.mjs"), join(repo, "node_modules/convex/bin/main.js")];
const legacyState = join(homedir(), ".convex/anonymous-convex-backend-state/anonymous-agent");
assert(!existsSync(legacyState), "Run the rehearsal under a fresh OS user to preserve existing anonymous Convex state.");
const fixtures = mkdtempSync(join(tmpdir(), "dualscreen-convex-recovery-"));
const cachedBackend = process.argv[2]?.match(/^--local-backend-version=([a-z0-9.-]+)$/)?.[1];
assert(process.argv.length === 2 || process.argv.length === 3 && cachedBackend,
  "Usage: node scripts/rehearse-convex-recovery.mjs [--local-backend-version=VERSION]");
const environment = {
  ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(CONVEX_|DUALSCREEN_|FEEDBACK_|RELAY_SECRET$|COHORT_KEY$|VITE_|GITHUB_ISSUES_TOKEN$|NODE_OPTIONS$)/.test(key))),
  CI: "1",
  CONVEX_AGENT_MODE: "anonymous",
  ...(cachedBackend ? { DUALSCREEN_CONVEX_CACHED_VERSION: cachedBackend } : {}),
};
const exec = promisify(execFile);
const processes = [];
const secret = () => randomBytes(32).toString("hex");
const api = makeFunctionReference;
const tables = ["publicConfig", "guests", "members", "preferences", "drawingRings", "drawings", "drawingRemovals", "moderationCases", "moderationSuspensions", "reports", "moderationAudit", "moderationAlerts"];
async function stopDeployments() {
  await Promise.all(processes.map(async (child) => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const exited = once(child, "exit");
    child.kill("SIGINT");
    const timeout = setTimeout(() => child.kill("SIGKILL"), 4_000).unref();
    try { await exited; } finally { clearTimeout(timeout); }
  }));
}

async function reservePorts() {
  const servers = await Promise.all(Array.from({ length: 4 }, async () => {
    const server = createServer();
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    return server;
  }));
  const ports = servers.map((server) => server.address().port);
  await Promise.all(servers.map((server) => new Promise((resolve) => server.close(resolve))));
  return ports;
}

async function launch(name, port, sitePort) {
  const cwd = join(fixtures, name);
  mkdirSync(cwd);
  for (const file of ["convex", "shared", "package.json", "tsconfig.base.json"]) {
    cpSync(join(repo, file), join(cwd, file), {
      recursive: true,
      filter: (path) => !["node_modules", ".convex"].includes(basename(path)) && !basename(path).startsWith(".env"),
    });
  }
  symlinkSync(join(repo, "node_modules"), join(cwd, "node_modules"), "dir");
  const origin = `http://127.0.0.1:${port}`;
  const site = `http://127.0.0.1:${sitePort}`;
  const child = spawn(process.execPath, [
    ...cli, "dev", "--local-cloud-port", String(port), "--local-site-port", String(sitePort), "--typecheck", "disable", "--codegen", "disable", "--tail-logs", "disable",
  ], { cwd, env: environment, stdio: ["ignore", "pipe", "pipe"] });
  processes.push(child);
  await new Promise((resolve, reject) => {
    let output = "";
    const timeout = setTimeout(() => reject(new Error(`The ${name} Convex fixture did not start\n${output}`)), 90_000).unref();
    const receive = (data) => {
      output = (output + data).slice(-8192);
      if (output.includes("Convex functions ready!")) {
        clearTimeout(timeout);
        resolve();
      }
    };
    child.stdout.on("data", receive);
    child.stderr.on("data", receive);
    child.once("error", reject);
    child.once("exit", (code) => {
      clearTimeout(timeout);
      reject(new Error(`The ${name} Convex fixture exited with ${code}\n${output}`));
    });
  });

  const local = readFileSync(join(cwd, ".env.local"), "utf8").split("\n");
  assert(local.includes("CONVEX_DEPLOYMENT=anonymous:anonymous-agent"));
  assert(local.includes(`CONVEX_URL=${origin}`));
  assert(local.includes(`CONVEX_SITE_URL=${site}`));
  assert(existsSync(join(cwd, ".convex/local/default/config.json")), "Expected a disposable project-local Convex deployment.");
  const options = { cwd, env: environment, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 30_000 };
  const command = (...args) => execFileSync(process.execPath, [...cli, ...args], options).trim();
  const json = (...args) => JSON.parse(command(...args) || "null");
  const bearer = secret();
  const secretFile = join(cwd, "relay-secret");
  writeFileSync(secretFile, bearer, { mode: 0o600 });
  try {
    command("env", "set", "RELAY_SECRET", "--from-file", secretFile);
  } finally {
    rmSync(secretFile);
  }
  return {
    origin, site, bearer, command,
    run: (fn, args) => json("run", fn, JSON.stringify(args)),
    rows: () => json("run", "--inline-query",
      `return Object.fromEntries(await Promise.all(${JSON.stringify(tables)}.map(async name => [name, await ctx.db.query(name).take(32)])));`),
    rateLimits: () => json("data", "rateLimits", "--component", "rateLimiter", "--format", "json", "--limit", "32"),
    client: new ConvexHttpClient(origin),
    restore: (archive) => exec(process.execPath, [...cli, "import", "--replace-all", "--yes", archive], options),
  };
}

function relay(deployment, operation, payload, bearer = deployment.bearer) {
  return fetch(deployment.site + "/public-relay/" + operation, {
    method: "POST",
    headers: { Authorization: `Bearer ${bearer}`, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(5_000),
  });
}

async function assertRelay(deployment, operation, payload) {
  const response = await relay(deployment, operation, payload);
  const result = await response.json();
  assert(response.ok, operation + ": " + (result?.error ?? response.status));
  return result;
}

async function admitted(deployment, name, room = "public:lobby") {
  const guest = { credential: secret(), lease: randomUUID() };
  const cohort = secret();
  const enrolled = await relay(deployment, "enroll", { credential: guest.credential, cohort, cohortKnown: true });
  assert.equal(enrolled.status, 200);
  const joined = await relay(deployment, "join", { ...guest, room, cohort, cohortKnown: true, nickname: name, color: 0, rulesVersion: 2 });
  assert.equal(joined.status, 200);
  return { guest, guestId: (await joined.json()).guestId };
}

async function draw(deployment, { guest }) {
  const data = Buffer.from([...Array.from({ length: 14 }, () => [255, 0]).flat(), 77, 0, 1, 1]).toString("base64");
  const response = await relay(deployment, "drawing", { ...guest, eventId: randomUUID(), drawing: { w: 228, h: 16, data } });
  assert.equal(response.status, 200);
  return (await response.json()).drawingId;
}

async function assertErased(deployment, guestId) {
  for (let attempt = 0; attempt < 12; attempt++) {
    const state = deployment.rows();
    const caseIds = new Set(state.moderationCases.filter((row) => row.targetGuestId === guestId).map((row) => row._id));
    const clean = !state.guests.some((row) => row._id === guestId) &&
      !state.members.some((row) => row.guestId === guestId) &&
      !state.drawings.some((row) => row.authorId === guestId || row.audience.includes(guestId)) &&
      !state.preferences.some((row) => row.guestId === guestId || row.targetGuestId === guestId) &&
      state.reports.every((row) => row.reporterId !== guestId &&
        (!caseIds.has(row.caseId) || ["nickname", "color", "drawing", "drawingId"].every((key) => !(key in row))));
    if (clean) return state;
    await delay(150);
  }
  throw new Error("Expected the guest and report-identifying fields to be erased after bounded cleanup");
}

async function assertClosed(destination, oldGuest) {
  const discovery = await relay(destination, "discover", {});
  assert.deepEqual((await discovery.json()).rooms, []);
  const preferences = await relay(destination, "preferences", { credential: oldGuest.credential });
  assert.equal(preferences.status, 503);
}

try {
  const ports = await reservePorts();
  const source = await launch("source", ports[0], ports[1]);
  console.log("Source Convex fixture ready on loopback");
  const target = await launch("target", ports[2], ports[3]);
  console.log("Restore Convex fixture ready on loopback");
  assert.notEqual(source.origin, target.origin);
  assert.notEqual(source.site, target.site);
  assert.notEqual(source.bearer, target.bearer);
  console.log("Started two distinct disposable anonymous Convex deployments");

  source.command("env", "set", "DUALSCREEN_PUBLIC_ROOMS", "true");
  source.run("moderation:setEnabled", { enabled: true });
  target.command("env", "set", "DUALSCREEN_RESTORE_MODE", "true");
  target.command("env", "set", "DUALSCREEN_PUBLIC_ROOMS", "false");
  target.run("moderation:setEnabled", { enabled: false });
  const destinationConfigId = target.rows().publicConfig[0]._id;

  const erased = await admitted(source, "EraseMe");
  const witnesses = [];
  for (const name of ["First", "Second", "Third"]) witnesses.push(await admitted(source, name));
  const sketch = await admitted(source, "Sketch", "public:sketch");
  await delay(31_000);
  const erasedDrawing = await draw(source, erased);
  const keptDrawing = await draw(source, witnesses[0]);
  const removedDrawing = await draw(source, witnesses[0]);
  await draw(source, sketch);
  for (const { guest } of witnesses) {
    await assertRelay(source, "report", {
      ...guest, targetGuestId: erased.guestId, drawingId: erasedDrawing, reason: "unsafe_content",
    });
  }
  await assertRelay(source, "report", {
    ...erased.guest, targetGuestId: witnesses[0].guestId, drawingId: keptDrawing, reason: "spam",
  });
  await assertRelay(source, "report", {
    ...witnesses[1].guest, targetGuestId: witnesses[0].guestId, drawingId: removedDrawing, reason: "spam",
  });
  await assertRelay(source, "report", {
    ...witnesses[0].guest, targetGuestId: witnesses[2].guestId, reason: "threats",
  });
  const cases = source.rows().moderationCases;
  source.run("moderation:removeDrawing", {
    caseId: cases.find(({ targetGuestId }) => targetGuestId === witnesses[0].guestId)._id, drawingId: removedDrawing,
  });
  const suspendedCaseId = cases.find(({ targetGuestId }) => targetGuestId === witnesses[2].guestId)._id;
  source.run("moderation:review", { caseId: suspendedCaseId, decision: "suspend" });
  source.run("moderation:applyEnrollmentCooldown", { caseId: suspendedCaseId });
  for (const [owner, other] of [[erased, witnesses[0]], [witnesses[1], erased], [witnesses[0], witnesses[2]]]) {
    await assertRelay(source, "preference", {
      credential: owner.guest.credential, targetGuestId: other.guestId, muted: true, blocked: false,
    });
  }
  const checkpoint = source.rows();
  assert(tables.every((table) => checkpoint[table].length > 0));
  assert(checkpoint.moderationCases.some(({ held }) => held));
  const limits = source.rateLimits();
  assert(limits.length > 0 && limits.length < 32);
  const archive = join(fixtures, "synthetic-checkpoint.zip");
  source.command("export", "--include-file-storage", "--path", archive);
  assert(statSync(archive).size > 0);
  const erasedResponse = await relay(source, "erase", { credential: erased.guest.credential });
  assert.equal(erasedResponse.status, 200);
  assert.equal((await erasedResponse.json()).guestId, erased.guestId);
  const live = await assertErased(source, erased.guestId);

  await assertClosed(target, erased.guest);
  const importInProgress = target.restore(archive);
  await Promise.all([importInProgress, assertClosed(target, erased.guest)]);
  await assertClosed(target, erased.guest);
  assert.equal((await relay(target, "discover", {}, source.bearer)).status, 401);
  assert.equal((await relay(target, "discover", {})).status, 200);
  assert.equal((await relay(source, "discover", {}, target.bearer)).status, 401);
  assert.equal((await relay(source, "discover", {})).status, 200);
  assert.equal(target.command("env", "get", "DUALSCREEN_RESTORE_MODE"), "true");
  assert.equal(target.command("env", "get", "DUALSCREEN_PUBLIC_ROOMS"), "false");

  const restored = target.rows();
  assert.notEqual(restored.publicConfig[0]._id, destinationConfigId);
  assert.deepEqual(restored, checkpoint);
  assert.deepEqual(target.rateLimits(), limits);
  console.log(`Restored all ${tables.length} application tables and the rate-limiter counters with original IDs and references`);
  assert(restored.guests.some((row) => row._id === erased.guestId));
  assert(!live.guests.some((row) => row._id === erased.guestId));
  assert.equal((await relay(target, "heartbeat", erased.guest)).status, 503);
  assert.equal((await relay(target, "erase", { credential: erased.guest.credential })).status, 503);
  await assert.rejects(target.client.mutation(api("publicGuestData:reapplyErasure"), { guestId: erased.guestId }), /public function/);
  assert.throws(() => target.run("publicGuestData:reapplyErasure", { guestId: erased.guestId }), /recovery_gates_open/);
  target.run("moderation:setEnabled", { enabled: false });
  assert.throws(() => target.run("moderation:setEnabled", { enabled: true }), /disabled/);
  target.run("publicGuestData:reapplyErasure", { guestId: erased.guestId });
  target.run("publicGuestData:reapplyErasure", { guestId: erased.guestId });
  const recovered = await assertErased(target, erased.guestId);
  assert.deepEqual(recovered.moderationCases, checkpoint.moderationCases);
  assert.deepEqual(recovered.reports.map((row) => [row._id, row.caseId, row.reason, row.cohort]), checkpoint.reports.map((row) => [row._id, row.caseId, row.reason, row.cohort]));
  assert.deepEqual(recovered.preferences, live.preferences);
  assert(recovered.drawings.some((row) => row._id === keptDrawing));
  assert.deepEqual(source.rows(), live);
  await assertClosed(target, erased.guest);
  target.command("env", "set", "DUALSCREEN_RESTORE_MODE", "false");
  assert.deepEqual((await assertRelay(target, "discover", {})).rooms, []);
  const expired = await relay(target, "preferences", { credential: erased.guest.credential });
  assert.equal((await expired.json()).error, "invalid_credential");
  const retained = await assertRelay(target, "preferences", { credential: witnesses[0].guest.credential });
  assert.deepEqual(retained, [{ targetGuestId: witnesses[2].guestId, muted: true, blocked: false }]);
  target.command("env", "set", "DUALSCREEN_RESTORE_MODE", "true");
  await assertClosed(target, erased.guest);
  console.log("Verified separate credentials, closed recovery gates, and replay of a prior erasure without the original credential");
} finally {
  await stopDeployments();
  rmSync(fixtures, { recursive: true, force: true });
}
