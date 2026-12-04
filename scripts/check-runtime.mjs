// Compare two VITE_SCENE_HOOK=1 production builds on the same runner.
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import os from "node:os";
import { resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { chromium } from "@playwright/test";
import { compareRuntime, readRuntimePolicy } from "./runtime-budget.mjs";
import { observeRuntimeVariant, runtimeObservation } from "./runtime-observation.mjs";
import { measureRuntime, runtimeEnvironment, runtimeWorkload } from "./runtime-profile.mjs";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    samples: { type: "string", default: "6" },
    confirm: { type: "string", default: "4" },
    "duration-ms": { type: "string", default: "3000" },
    cpu: { type: "string", default: "1" },
    port: { type: "string", default: "9075" },
    out: { type: "string" },
  },
});
const samples = Number(values.samples);
const confirm = Number(values.confirm);
const durationMs = Number(values["duration-ms"]);
const cpu = Number(values.cpu);
const port = Number(values.port);
if (positionals.length !== 2 || !Number.isSafeInteger(samples) || samples < 1 ||
    !Number.isSafeInteger(confirm) || confirm < 0 || !Number.isSafeInteger(durationMs) || durationMs < 1000 ||
    !Number.isFinite(cpu) || cpu < 1 || !Number.isSafeInteger(port) || port < 1024 || port > 65535) {
  throw new Error("Usage: node scripts/check-runtime.mjs <reference worktree> <candidate worktree> [--samples 6] [--confirm 4] [--duration-ms 3000] [--cpu 1] [--port 9075] [--out report.json]");
}

const policy = readRuntimePolicy(JSON.parse(await readFile(new URL("../docs/benchmarks/runtime-baseline.json", import.meta.url), "utf8")));
const referenceRevision = execFileSync("git", ["-C", resolve(positionals[0]), "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
if (referenceRevision !== policy.revision) throw new Error(`Expected runtime reference ${policy.revision}, received ${referenceRevision}`);
const candidateRevision = execFileSync("git", ["-C", resolve(positionals[1]), "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const [referenceIndexSha256, candidateIndexSha256] = await Promise.all(positionals.map(async (root) => {
  return createHash("sha256").update(await readFile(resolve(root, "client/dist/index.html"))).digest("hex");
}));
const running = new Set();
async function start(root, signal) {
  const cwd = resolve(root);
  const url = `http://localhost:${port}`;
  const probe = createServer().listen(port);
  await once(probe, "listening");
  await new Promise((resolve, reject) => probe.close((error) => error ? reject(error) : resolve()));
  signal.throwIfAborted();
  const workers = existsSync(resolve(cwd, "wrangler.toml"));
  const entry = workers
    ? ["node_modules/wrangler/bin/wrangler.js", "dev", "--local", "--env", "test", "--port", String(port)]
    : ["server/dist/main.js"];
  const child = spawn(process.execPath, entry, {
    cwd,
    env: { ...process.env, PORT: String(port), STATIC_DIR: resolve(cwd, "client/dist"), ALLOWED_ORIGINS: url, WRANGLER_SEND_METRICS: "false" },
    stdio: ["ignore", "inherit", "inherit"],
  });
  const server = { child, closed: once(child, "close"), url };
  running.add(server);
  for (let i = 0; i < 120; i++) {
    if (child.exitCode !== null || child.signalCode !== null) throw new Error(`Server stopped for ${cwd}`);
    const ready = await fetch(`${url}/health`, { signal: AbortSignal.any([signal, AbortSignal.timeout(1000)]) })
      .then((res) => res.ok, () => false);
    signal.throwIfAborted();
    if (ready && child.exitCode === null) return server;
    await sleep(250, undefined, { signal });
  }
  throw new Error(`Production server did not become healthy for ${cwd}`);
}

async function stop(server) {
  server.child.kill();
  await server.closed;
  running.delete(server);
}

let browser;
try {
  const [reference, candidate] = positionals;
  const deadline = performance.now() + runtimeObservation.comparisonTimeoutMs;
  browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const settings = { ...runtimeEnvironment, cpu, durationMs, workload: runtimeWorkload, observation: runtimeObservation };
  const pairs = [];
  const runner = {
    cpu: os.cpus()[0]?.model, logicalCores: os.cpus().length, platform: os.platform(), release: os.release(),
    architecture: os.arch(), memoryBytes: os.totalmem(), node: process.version,
  };
  let renderer;
  let measuring;
  let results;
  async function saveReport(results, outcome, failure) {
    if (!values.out) return;
    const report = {
      kind: "Headless desktop simulation", outcome, referenceRevision, candidateRevision, referenceIndexSha256, candidateIndexSha256,
      renderer, browser: browser.version(), runner, settings, pairs, results, failure,
    };
    await writeFile(values.out, JSON.stringify(report, null, 2) + "\n");
  }
  async function measurePairs(count) {
    for (let i = 0; i < count; i++) {
      const pair = {};
      const variants = pairs.length % 2 === 0 ? [["reference", reference], ["candidate", candidate]]
        : [["candidate", candidate], ["reference", reference]];
      for (const [name, root] of variants) {
        const observation = { pair: pairs.length + 1, variant: name, lastPhase: "before observation", phaseStartedAtMs: 0 };
        measuring = observation;
        const label = `Runtime pair ${observation.pair}: ${name}`;
        let server;
        try {
          const measured = await observeRuntimeVariant({
            label, deadline,
            onProgress(phase, elapsedMs) {
              observation.lastPhase = phase;
              observation.phaseStartedAtMs = elapsedMs;
              console.log(`${label}: ${phase} (+${elapsedMs} ms)`);
            },
          }, async ({ progress, signal }) => {
            progress("starting production server");
            server = await start(root, signal);
            signal.throwIfAborted();
            return measureRuntime(browser, server.url, {
              ...settings, referenceBrowser: name === "reference" ? policy.referenceBrowser : undefined,
            }, progress);
          });
          renderer ??= measured.renderer;
          if (renderer !== measured.renderer || !/swiftshader/i.test(renderer)) throw new Error("Runtime samples used different or unexpected renderers");
          pair[name] = measured;
        } finally {
          if (server) await stop(server);
        }
      }
      measuring = undefined;
      pairs.push(pair);
      results = compareRuntime(pairs, policy);
      await saveReport(results, "in progress");
      console.log(`Measured runtime pair ${pairs.length}`);
    }
  }

  try {
    await measurePairs(samples);
    if (confirm && results.some(({ exceeded }) => exceeded)) {
      console.log(`Measuring ${confirm} additional pairs to confirm the initial regression estimates`);
      await measurePairs(confirm);
    }
  } catch (error) {
    if (measuring) {
      console.error(`Runtime pair ${measuring.pair}: ${measuring.variant} incomplete during ${measuring.lastPhase} (began at +${measuring.phaseStartedAtMs} ms)`);
    }
    await saveReport(results ?? [], "incomplete", { ...measuring, message: error.message });
    throw error;
  }
  const failed = results.some(({ exceeded }) => exceeded);
  await saveReport(results, failed ? "budget exceeded" : "passed");
  console.log("Headless desktop simulation");
  console.table(results.map(({ name, referenceMedian, candidateMedian, regressionPercent, limitPercent, result }) => ({
    metric: name, reference: referenceMedian.toFixed(2), candidate: candidateMedian.toFixed(2),
    regression: `${regressionPercent.toFixed(2)}%`, limit: `${limitPercent}%`, result,
  })));
  if (failed) {
    process.exitCode = 1;
    if (results.some(({ result }) => result === "regression")) {
      console.error("Consistent runtime regression. Resolve it or record a measured exception in docs/benchmarks/runtime-baseline.json.");
    }
    if (results.some(({ result }) => result === "inconclusive")) {
      console.error("The runtime budget could not be verified for metrics with a mixed result above the limit.");
    }
  }
} finally {
  await browser?.close();
  await Promise.all([...running].map(stop));
}
