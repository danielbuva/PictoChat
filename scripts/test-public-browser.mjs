import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

const args = process.argv.slice(2);
const backendVersion = args.find((arg) => arg.startsWith("--local-backend-version="))?.split("=")[1];
assert(args.every((arg) => arg === "--install-browsers" || /^--local-backend-version=[a-z0-9.-]+$/.test(arg)),
  "Usage: node scripts/test-public-browser.mjs [--install-browsers] [--local-backend-version=VERSION]");
assert(Number(process.versions.node.split(".")[0]) >= 22, "Use Node 22 or later for the public browser fixture");
assert(process.platform !== "win32", "Run the fixture on Linux or macOS");

const root = fileURLToPath(new URL("../", import.meta.url));
const backends = join(homedir(), ".convex/anonymous-convex-backend-state");
// Convex can otherwise reuse a pre-project-local anonymous-agent directory.
assert(!existsSync(join(backends, "anonymous-agent")), "Legacy Convex anonymous-agent state exists. Run the fixture with a fresh OS user or in CI to preserve that state.");

const engines = ["chromium", "webkit"];
const suites = [
  { spec: "public-rooms", optIn: "PUBLIC_BROWSER_E2E" },
  { spec: "public-guest-data", optIn: "PUBLIC_ERASURE_E2E" },
];
const stopRequested = new AbortController();
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => stopRequested.abort(new Error(`Received ${signal}`)));
}

const fixture = await mkdtemp(join(tmpdir(), "dualscreen-public-browser-"));
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  !/^(CLOUDFLARE_|WRANGLER_|CONVEX_|DUALSCREEN_|FEEDBACK_|RELAY_SECRET$|COHORT_KEY$|GITHUB_ISSUES_TOKEN$|VITE_|E2E_|PUBLIC_(?:BROWSER|ERASURE)_E2E$|NODE_OPTIONS$|NODE_ENV$|PORT$|TRUST_PROXY$|ALLOWED_ORIGINS$)/.test(key)));
env.PATH = `${dirname(process.execPath)}:${env.PATH ?? ""}`;
env.CI = "1";
env.WRANGLER_SEND_METRICS = "false";
env.CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV = "false";
const children = new Set();
const convex = "node_modules/convex/bin/main.js";
const convexPreload = join(root, "scripts/transport-probe/local-convex.mjs");
const playwright = "node_modules/playwright/cli.js";
const wrangler = "node_modules/wrangler/bin/wrangler.js";

function start(label, command, parameters, { extraEnv, observeLog } = {}) {
  stopRequested.signal.throwIfAborted();
  const child = spawn(command, parameters, {
    cwd: fixture, env: { ...env, ...extraEnv }, detached: true,
    stdio: ["ignore", observeLog ? "pipe" : "inherit", observeLog ? "pipe" : "inherit"],
  });
  if (observeLog) {
    for (const [input, output] of [[child.stdout, process.stdout], [child.stderr, process.stderr]]) {
      input.pipe(output, { end: false });
      input.setEncoding("utf8").on("data", observeLog);
    }
  }
  const finished = new Promise((resolve) => {
    child.once("error", (error) => resolve(error));
    child.once("exit", (code, signal) =>
      resolve(code === 0 ? null : new Error(`${label} exited with ${signal ?? code}`)));
  });
  const task = { child, finished, label };
  children.add(task);
  return task;
}

async function within(task, action, ms) {
  const complete = new AbortController();
  const signal = AbortSignal.any([stopRequested.signal, AbortSignal.timeout(ms), complete.signal]);
  signal.throwIfAborted();
  const timeout = new Promise((_, reject) => {
    signal.addEventListener("abort", () => reject(new Error(`${task.label}: ${signal.reason.message}`)), { once: true });
  });
  const exited = task.finished.then((error) => {
    if (error) throw error;
    if (action) throw new Error(`${task.label} exited before it was ready`);
  });
  try {
    await Promise.race(action ? [action(signal), exited, timeout] : [exited, timeout]);
  } finally {
    complete.abort();
  }
}

async function stop(task) {
  function kill(signal) {
    if (!task.child.pid) return;
    try {
      // Convex starts a native backend and Playwright starts browser processes.
      process.kill(-task.child.pid, signal);
    } catch (error) {
      const exited = task.child.exitCode !== null || task.child.signalCode !== null;
      if (error.code !== "ESRCH" && !(error.code === "EPERM" && exited)) throw error;
    }
  }
  const finished = task.finished.then(() => true);
  kill("SIGTERM");
  if (!(await Promise.race([finished, sleep(3_000, false, { ref: false })]))) {
    kill("SIGKILL");
    if (!(await Promise.race([finished, sleep(2_000, false, { ref: false })]))) {
      throw new Error(`${task.label} could not be stopped`);
    }
  }
  children.delete(task);
}

async function run(label, command, parameters, ms, options) {
  const task = start(label, command, parameters, options);
  try {
    await within(task, null, ms);
  } finally {
    await stop(task);
  }
}

async function reservePorts(count) {
  const sockets = Array.from({ length: count }, () => createServer());
  try {
    return await Promise.all(sockets.map((socket) => new Promise((resolve, reject) => {
      socket.once("error", reject).listen(0, "127.0.0.1", () => resolve(socket.address().port));
    })));
  } finally {
    await Promise.all(sockets.map((socket) => new Promise((resolve) => socket.close(resolve))));
  }
}

async function relayReady(port, operator, signal) {
  const base = `http://localhost:${port}`;
  while (!signal.aborted) {
    try {
      const health = await fetch(base + "/health", { signal: AbortSignal.any([signal, AbortSignal.timeout(500)]) });
      if ((await health.json()).ok === true) {
        const opened = await fetch(base + "/api/public-rooms/operator", {
          method: "POST",
          headers: { Authorization: "Bearer " + operator, "Content-Type": "application/json" },
          body: JSON.stringify({ enabled: true }),
          signal: AbortSignal.any([signal, AbortSignal.timeout(1500)]),
        });
        if (!opened.ok) throw new Error("Public operator route is not ready");
        const discovery = await fetch(base + "/api/public-rooms", { signal: AbortSignal.any([signal, AbortSignal.timeout(1000)]) });
        if (discovery.ok && (await discovery.json()).rooms.some(({ id }) => id === "public:lobby")) return;
      }
    } catch {
      // Allow readiness checks while the relay starts listening.
    }
    await sleep(100, undefined, { signal, ref: false });
  }
  signal.throwIfAborted();
}

try {
  const sources = [
    "package.json", "package-lock.json", "tsconfig.base.json", "playwright.config.ts", "wrangler.toml",
    "client", "server", "shared", "convex", "worker", "tests/e2e",
    "scripts/check-dist.mjs", "scripts/check-dist.d.mts", "scripts/check-downloads.mjs",
    "docs/benchmarks/download-baseline.json",
  ];
  await Promise.all(sources.map((name) => cp(join(root, name), join(fixture, name), {
    recursive: true,
    filter: (path) => !/^(node_modules|dist|\.convex|\.wrangler|\.env(?:\..*)?|\.dev\.vars(?:\..*)?)$/.test(basename(path)),
  })));
  await run("Install locked dev dependencies", "npm", ["ci", "--include=dev"], 120_000);
  if (args.includes("--install-browsers")) {
    await run("Install Playwright browsers", process.execPath,
      [playwright, "install", "--with-deps", ...engines], 300_000);
  }
  await run("Public client build", "npm", ["run", "build", "-w", "client", "--", "--manifest"], 120_000,
    { extraEnv: { VITE_PUBLIC_ROOMS: "true" } });
  const manifest = JSON.parse(await readFile(join(fixture, "client/dist/.vite/manifest.json"), "utf8"));
  assert(manifest["src/publicRooms/PublicRoomPanel.tsx"]?.isDynamicEntry, "The public room panel must remain a lazy chunk");
  assert(manifest["src/publicRooms/PublicGuestDataPanel.tsx"]?.isDynamicEntry, "The guest data panel must remain a lazy chunk");
  const failures = [];
  try {
    await run("Public download budgets", process.execPath, ["scripts/check-downloads.mjs"], 15_000);
  } catch (error) {
    stopRequested.signal.throwIfAborted();
    // Still exercise the isolated browsers and report any test failures alongside the budget failure.
    failures.push(error);
  }

  const [cloudPort, sitePort, workerPort] = await reservePorts(3);
  const siteUrl = `http://127.0.0.1:${sitePort}`;
  const convexFlags = ["--import", convexPreload, convex];
  const extraEnv = { CONVEX_AGENT_MODE: "anonymous" };
  if (backendVersion) extraEnv.DUALSCREEN_CONVEX_CACHED_VERSION = backendVersion;
  let logTail = "";
  const pushed = Promise.withResolvers();
  const backend = start("Anonymous Convex", process.execPath,
    [...convexFlags, "dev", "--local-cloud-port", String(cloudPort), "--local-site-port", String(sitePort),
      "--codegen", "disable", "--tail-logs", "disable",
      ...(backendVersion ? ["--local-backend-version", backendVersion] : [])],
    { extraEnv, observeLog: (text) => {
      logTail = (logTail + text).slice(-1024);
      if (logTail.includes("Convex functions ready!")) pushed.resolve();
    } });
  await within(backend, () => pushed.promise, 120_000);
  const selection = parseEnv(await readFile(join(fixture, ".env.local"), "utf8"));
  assert.equal(selection.CONVEX_DEPLOYMENT, "anonymous:anonymous-agent");
  assert.equal(selection.CONVEX_URL, `http://127.0.0.1:${cloudPort}`);
  assert.equal(selection.CONVEX_SITE_URL, siteUrl);
  assert(existsSync(join(fixture, ".convex/local/default/config.json")), "Convex did not create project-local state");

  const admin = (...command) => run(`Convex ${command[0]}`, process.execPath,
    [...convexFlags, ...command], 30_000, { extraEnv });
  const secret = randomBytes(32).toString("hex");
  const secretFile = join(fixture, "relay-secret");
  await writeFile(secretFile, secret, { mode: 0o600 });
  await admin("env", "set", "RELAY_SECRET", "--from-file", secretFile);
  await rm(secretFile);
  await admin("env", "set", "DUALSCREEN_PUBLIC_ROOMS", "true");
  await admin("run", "moderation:setEnabled", '{"enabled":true}');

  const operator = randomBytes(32).toString("hex");
  const devVars = [
    "DUALSCREEN_PUBLIC_RELAY=true",
    `DUALSCREEN_PUBLIC_CONVEX_SITE_URL=${siteUrl}`,
    `RELAY_SECRET=${secret}`,
    `DUALSCREEN_PUBLIC_OPERATOR_SECRET=${operator}`,
    "DUALSCREEN_TURNSTILE_SITE_KEY=1x00000000000000000000AA",
    "DUALSCREEN_TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA",
  ];
  const runs = engines.flatMap((engine) => suites.map((suite) => ({ engine, ...suite })));
  for (const { engine, spec, optIn } of runs) {
    const label = `${spec} (${engine})`;
    let worker;
    const state = join(fixture, `workerd-${spec}-${engine}`);
    try {
      await writeFile(join(fixture, ".dev.vars.test"), [...devVars,
        `COHORT_KEY=${randomBytes(32).toString("hex")}`,
      ].join("\n"), { mode: 0o600 });
      worker = start(`Workerd for ${label}`, process.execPath, [
        wrangler, "dev", "--local", "--env", "test", "--ip", "127.0.0.1", "--port", String(workerPort),
        "--inspector-port", "0", "--show-interactive-dev-session=false", "--log-level", "warn", "--persist-to", state,
      ]);
      await within(worker, (signal) => relayReady(workerPort, operator, signal), 25_000);
      await run(label, process.execPath, [playwright, "test", `tests/e2e/${spec}.spec.ts`,
        `--project=${engine}`, "--workers=1", "--trace=retain-on-failure",
        `--output=${join(root, "test-results-public", `${spec}-${engine}`)}`], 160_000, {
        extraEnv: {
          ...extraEnv, [optIn]: "1", VITE_PUBLIC_ROOMS: "true", E2E_PORT: String(workerPort),
          E2E_CONVEX_PRELOAD: convexPreload, E2E_PUBLIC_OPERATOR: operator,
        },
      });
    } catch (error) {
      stopRequested.signal.throwIfAborted();
      failures.push(error);
    } finally {
      if (worker) await stop(worker);
    }
  }
  if (failures.length) throw new AggregateError(failures, "Public build or browser checks failed");
} finally {
  try {
    await Promise.all([...children].map(stop));
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
}
