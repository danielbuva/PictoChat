// Emulator benchmark harness (Milestone 1). Identical workloads and procedure
// for every core; see docs/EMULATORS.md for how to read the output.
//
//   node scripts/emu-bench/run.mjs [options]
//     --cores melonds,melonds-simd,desmume2015,melonds-libretro,desmume
//     --gpu swiftshader|metal|both        (default both; label recorded per run)
//     --browser chromium|webkit            (default chromium)
//     --configs standalone,flat,scene,scene-dpr2,cpu4x,scene-cpu4x,main-thread,hires
//     --workloads dual-screen-input,stress-3d
//     --seconds 8                          measurement window per speed mode
//     --out docs/benchmarks/emulators/<name>.json
//     --representative                     ALSO run local commercial games (see below)
//
// Representative runs read the user's own game files directly from
// EMU_GAMES_DIR (never copied; served to the local headless browser through
// request interception only). Committed output names them anonymously
// ("Commercial title A — 3D action"); the mapping and screenshots go to the
// gitignored scripts/emu-bench/.local/ directory.
//
// Needs: built fixtures (tests/fixtures/roms/build.sh), the shipped core in
// client/public/cores/melonds and bench-only cores in scripts/emu-bench/.cores
// (scripts/cores/*/build.sh). Starts its own Vite dev server.
import { spawn, execSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { createReadStream, statSync } from "node:fs";
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync } from "node:fs";
import os from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium, webkit } from "@playwright/test";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith("--")) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith("--") ? all[i + 1] : "1"]);
    return acc;
  }, []),
);
const list = (v, d) => (v ?? d).split(",").filter(Boolean);
const CORES = list(args.cores, "melonds,melonds-simd,desmume2015,melonds-libretro,desmume");
const BROWSER = args.browser ?? "chromium"; // chromium | webkit (WebKit: GPU flags, CDP throttling and long tasks n/a)
const GPUS = BROWSER === "webkit" ? ["webkit-default"] : args.gpu === "both" || !args.gpu ? ["swiftshader", "metal"] : list(args.gpu);
const CONFIGS = list(args.configs, "standalone");
const WORKLOADS = list(args.workloads, "dual-screen-input,stress-3d");
const SECONDS = Number(args.seconds ?? 8);
const PORT = Number(args.port ?? 5199);
const BASE = `http://127.0.0.1:${PORT}`;
const REPRESENTATIVE = !!args.representative;
const GAMES_DIR = process.env.EMU_GAMES_DIR;

const GPU_ARGS = {
  swiftshader: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  metal: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"],
};

// Representative games: anonymous label -> file name (local only; never written to committed output).
const GAMES = {
  "Commercial title A — 3D action": process.env.EMU_GAME_A,
  "Commercial title B — 2D adventure": process.env.EMU_GAME_B,
};

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

function environment() {
  let osVersion = `${os.type()} ${os.release()}`;
  try {
    osVersion = execSync("sw_vers -productName", { encoding: "utf8" }).trim() + " " + execSync("sw_vers -productVersion", { encoding: "utf8" }).trim();
  } catch {}
  const cores = {};
  for (const [id, file] of [
    ["melonds", "client/public/cores/melonds/melonds.wasm"],
    ["melonds-simd", "client/public/cores/melonds/melonds-simd.wasm"],
    ["melonds-libretro", "scripts/emu-bench/.cores/melonds-libretro/melonds-libretro.wasm"],
    ["desmume2015", "scripts/emu-bench/.cores/desmume2015/desmume2015.wasm"],
    ["desmume", "scripts/emu-bench/.cores/desmume/desmume.wasm"],
  ]) {
    const p = join(root, file);
    if (existsSync(p)) { const b = readFileSync(p); cores[id] = { wasmBytes: b.length, sha256: sha256(b) }; }
  }
  const fixtures = {};
  for (const w of ["dual-screen-input", "stress-3d"]) {
    const p = join(root, `tests/fixtures/roms/dist/${w}.nds`);
    if (existsSync(p)) fixtures[w] = sha256(readFileSync(p));
  }
  return {
    machine: { cpu: os.cpus()[0]?.model, logicalCores: os.cpus().length, memoryGiB: Math.round(os.totalmem() / 2 ** 30), os: osVersion, arch: os.arch() },
    node: process.version,
    note: "Desktop, headless Chromium driven by Playwright. NOT mobile performance.",
    cores,
    fixtures,
  };
}

async function startVite() {
  const proc = spawn("npx", ["vite", "--port", String(PORT), "--strictPort", "--host", "127.0.0.1", "--bypass-lock"], {
    cwd: join(root, "client"),
    stdio: ["ignore", "pipe", "pipe"],
  });
  proc.stderr.on("data", (d) => process.env.DEBUG && process.stderr.write(d));
  for (let i = 0; i < 120; i++) {
    try {
      const r = await fetch(`${BASE}/emu-lab.html`);
      if (r.ok) return proc;
    } catch {}
    await sleep(500);
  }
  proc.kill();
  throw new Error("vite did not start");
}

async function newPage(browser, { dpr = 1, flat = true, accessories = false } = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: dpr });
  await context.addInitScript(([flat, accessories]) => {
    localStorage.setItem(
      "dualscreen:v1",
      JSON.stringify({
        state: {
          profile: { nickname: "Bench", color: 3, message: "", birthMonth: 1, birthDay: 1, configured: true },
          hardware: {
            model: "lite", shell: "polar-white", buttons: "default", stylus: "default",
            charm: accessories ? "cat" : null, charms: accessories ? ["cat", "star", "heart"] : [], strap: accessories ? "blue" : null,
          },
          view: flat ? "flat" : "3d",
        },
        version: 1,
      }),
    );
  }, [flat, accessories]);
  const page = await context.newPage();
  page.on("pageerror", (e) => console.warn("  pageerror:", e.message));
  page.on("console", (m) => m.type() === "error" && console.warn("  console:", m.text()));
  return { context, page };
}

async function gpuInfo(page) {
  return page.evaluate(() => {
    const c = document.createElement("canvas");
    const gl = c.getContext("webgl2") || c.getContext("webgl");
    if (!gl) return { renderer: "none" };
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    return { renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER), vendor: ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : "" };
  });
}

/**
 * Streams the user's local game files to the headless browser from a
 * loopback-only server that knows exactly those files under random tokens and
 * lives only as long as this process. Nothing is copied or put in a served
 * directory. (CDP request interception cannot carry 128 MB bodies.)
 */
async function startLocalGameServer(files) {
  const tokens = new Map();
  const urls = {};
  for (const [label, file] of Object.entries(files)) {
    const t = randomBytes(16).toString("hex");
    tokens.set(`/${t}.bin`, file);
    urls[label] = t;
  }
  const server = createServer((req, res) => {
    const file = tokens.get((req.url ?? "").split("?")[0]);
    res.setHeader("Access-Control-Allow-Origin", BASE);
    if (!file) { res.statusCode = 404; return res.end(); }
    res.setHeader("Content-Type", "application/octet-stream");
    res.setHeader("Content-Length", statSync(file).size);
    res.setHeader("Cache-Control", "no-store");
    createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  for (const k of Object.keys(urls)) urls[k] = `http://127.0.0.1:${port}/${urls[k]}.bin`;
  return { server, urls };
}

// The procedure, run in the page. `host` is "lab" (standalone) or "app" (virtual console).
async function measure(page, { host, core, mode, romUrl, seconds, fixture, options, script }) {
  return page.evaluate(
    async ({ host, core, mode, romUrl, seconds, fixture, options, script }) => {
      const rom = new Uint8Array(await (await fetch(romUrl)).arrayBuffer());
      const result = { romBytes: rom.length };
      let c;
      let bench;
      let makeCore;
      if (host === "lab") {
        const lab = window.__lab;
        bench = lab.bench;
        const booted = await lab.boot(core, mode, rom, { options });
        c = booted.core;
        makeCore = booted.make;
      } else {
        for (let i = 0; i < 100 && !window.__dualscreenEmu; i++) await new Promise((r) => setTimeout(r, 100));
        const emu = window.__dualscreenEmu;
        bench = await emu.bench();
        c = await emu.boot(core, rom, { mode, options });
        makeCore = async () => {
          const { createCore } = await import("/src/emu/registry.ts");
          const x = createCore(core, { mode, options });
          await x.init();
          return x;
        };
      }
      result.initMs = c.initMs;
      result.loadMs = c.loadMs;
      result.mode = c.mode;
      result.sampleRate = c.sampleRate;
      // Scripted input for representative games: tap A / START / SELECT once a
      // second (frame-exact, emulated as fast as possible) to get into gameplay.
      if (script) {
        c.setSpeed(0);
        c.pause();
        const t0 = performance.now();
        const order = [1, 8, 4];
        for (let f = 0; f < script.frames; f += 60) {
          c.setInput({ keys: order[(f / 60) % 3], touch: { down: false, x: 0, y: 0 } });
          await c.step(4);
          c.setInput({ keys: 0, touch: { down: false, x: 0, y: 0 } });
          await c.step(56);
        }
        result.scriptMs = performance.now() - t0;
        c.setSpeed(1);
        c.start();
      }
      await bench.sleep(2000); // warm-up at hardware speed
      if (fixture === "dual-screen-input") {
        result.frameCounterAdvancing = (await bench.frameCounter(c)) !== (await (async () => { await bench.sleep(500); return bench.frameCounter(c); })());
        result.echo = await bench.echo(c);
      }
      result.unthrottled = await bench.run(c, 0, seconds);
      result.throttled = await bench.run(c, 1, seconds);
      if (fixture === "dual-screen-input") {
        result.latency = await bench.latency(c, 20);
        if (host === "lab") result.save = await bench.saveRoundTrip(c, makeCore, rom);
      }
      result.memory = await bench.memory(c);
      return result;
    },
    { host, core, mode, romUrl, seconds, fixture, options, script },
  );
}

async function screenshotScreens(page, path) {
  const data = await page.evaluate(async () => {
    const c = window.__lab?.core ?? window.__dualscreenEmu?.core;
    const bench = window.__lab?.bench ?? (await window.__dualscreenEmu.bench());
    const f = await bench.nextFrame(c);
    const canvas = document.createElement("canvas");
    canvas.width = 256; canvas.height = 384;
    const g = canvas.getContext("2d");
    g.putImageData(new ImageData(f.top, 256, 192), 0, 0);
    g.putImageData(new ImageData(f.bottom, 256, 192), 0, 192);
    return canvas.toDataURL("image/png");
  });
  writeFileSync(path, Buffer.from(data.split(",")[1], "base64"));
}

const CONFIG_DEFS = {
  standalone: { host: "lab", url: "/emu-lab.html" },
  "main-thread": { host: "lab", url: "/emu-lab.html", mode: "main" },
  hires: { host: "lab", url: "/emu-lab.html", options: { desmume_internal_resolution: "512x384" }, only: ["desmume2015", "desmume"] },
  // CDP CPU throttling slows the page's main thread only, not dedicated workers,
  // so the core runs on the main thread to feel the 4x slowdown.
  cpu4x: { host: "lab", url: "/emu-lab.html", cpu: 4, mode: "main" },
  "cpu4x-worker": { host: "lab", url: "/emu-lab.html", cpu: 4 },
  flat: { host: "app", url: "/", flat: true },
  scene: { host: "app", url: "/", flat: false, accessories: true, dpr: 1 },
  "scene-dpr2": { host: "app", url: "/", flat: false, accessories: true, dpr: 2 },
  "scene-main-thread": { host: "app", url: "/", flat: false, accessories: true, dpr: 1, mode: "main" },
  "scene-cpu4x": { host: "app", url: "/", flat: false, accessories: true, dpr: 1, cpu: 4, mode: "main" },
  "scene-cpu4x-worker": { host: "app", url: "/", flat: false, accessories: true, dpr: 1, cpu: 4 },
};

function short(r) {
  if (r.error) return `ERROR ${r.error}`;
  const u = r.unthrottled, t = r.throttled;
  const bits = [
    `unthrottled ${u.emulatedFps.toFixed(1)} fps (${(u.speedVsHardware * 100).toFixed(0)}%)`,
    `throttled ${t.emulatedFps.toFixed(1)} fps core p95 ${t.coreMs.p95.toFixed(2)} ms`,
    `underruns ${t.audio?.underruns ?? "-"}`,
    `longtasks ${t.main.longTasks}`,
    `raf p95 ${t.main.raf.p95.toFixed(1)}`,
    `lag p99 ${t.main.eventLoopLag.p99.toFixed(1)} ms`,
  ];
  if (r.latency) bits.push(`latency p50 ${r.latency.toPaintMs.p50.toFixed(1)} ms`);
  if (r.save) bits.push(`save ${r.save.ok ? "ok" : "FAIL"}`);
  return bits.join(" | ");
}

async function main() {
  const env = environment();
  console.log(`Machine: ${env.machine.cpu}, ${env.machine.logicalCores} threads, ${env.machine.os}`);
  const vite = await startVite();
  const gameFiles = {};
  if (REPRESENTATIVE && (!GAMES_DIR || Object.values(GAMES).some((f) => !f))) {
    throw new Error("--representative needs EMU_GAMES_DIR, EMU_GAME_A and EMU_GAME_B (your own local game files; never committed)");
  }
  if (REPRESENTATIVE) for (const [label, file] of Object.entries(GAMES)) if (existsSync(join(GAMES_DIR, file))) gameFiles[label] = join(GAMES_DIR, file);
  const games = REPRESENTATIVE ? await startLocalGameServer(gameFiles) : null;
  const runs = [];
  const localNames = {};
  const localDir = join(root, "scripts/emu-bench/.local");
  try {
    for (const gpu of GPUS) {
      const browser = BROWSER === "webkit"
        ? await webkit.launch({ headless: true })
        : await chromium.launch({ headless: true, args: [...GPU_ARGS[gpu], "--autoplay-policy=no-user-gesture-required"] });
      const browserVersion = browser.version();
      let renderer = null;
      for (const configName of CONFIGS) {
        const cfg = CONFIG_DEFS[configName];
        if (!cfg) throw new Error(`unknown config ${configName}`);
        const workloads = WORKLOADS.map((w) => ({ kind: "synthetic", name: w, url: `/__fixtures/roms/${w}.nds` }));
        if (REPRESENTATIVE && (configName === "standalone" || configName === "scene")) {
          for (const [label, file] of Object.entries(gameFiles)) workloads.push({ kind: "representative", name: label, url: games.urls[label], file });
        }
        for (const wl of workloads) {
          for (const core of CORES) {
            if (cfg.only && !cfg.only.includes(core)) continue;
            const { context, page } = await newPage(browser, { dpr: cfg.dpr ?? 1, flat: cfg.flat ?? true, accessories: cfg.accessories });
            await page.goto(`${BASE}${cfg.url}`);
            if (cfg.host === "lab") await page.waitForFunction(() => window.__lab);
            else await page.waitForFunction(() => window.__dualscreenEmu && window.__dualscreen);
            if (!renderer) renderer = await gpuInfo(page);
            let cdp = null;
            if (cfg.cpu && BROWSER === "chromium") {
              cdp = await context.newCDPSession(page);
              await cdp.send("Emulation.setCPUThrottlingRate", { rate: cfg.cpu });
            }
            const label = `[${gpu}] ${configName} / ${wl.name} / ${core}`;
            process.stdout.write(`${label} ... `);
            let r;
            try {
              r = await measure(page, {
                host: cfg.host, core, mode: cfg.mode ?? "worker", romUrl: wl.url.startsWith("http") ? wl.url : `${BASE}${wl.url}`, seconds: SECONDS,
                fixture: wl.kind === "synthetic" ? wl.name : null, options: cfg.options,
                script: wl.kind === "representative" ? { frames: 5400 } : null,
              });
              if (wl.kind === "representative") {
                mkdirSync(localDir, { recursive: true });
                const shot = join(localDir, `${gpu}-${configName}-${core}-${wl.name.split(" — ")[0].replace(/\s+/g, "-")}.png`);
                await screenshotScreens(page, shot);
                localNames[wl.name] = wl.file;
              }
            } catch (e) {
              r = { error: String(e?.message ?? e).split("\n")[0] };
            }
            if (wl.kind === "representative") delete r.romBytes; // keep committed output anonymous
            console.log(short(r));
            runs.push({ gpu, config: configName, workloadKind: wl.kind, workload: wl.name, core, cpuThrottle: cfg.cpu ?? 1, dpr: cfg.dpr ?? 1, view: cfg.host === "lab" ? "standalone" : cfg.flat ? "flat" : "3d", ...r });
            if (cdp) await cdp.detach().catch(() => {});
            await context.close();
          }
        }
      }
      env[`browser_${gpu}`] = { engine: BROWSER, version: browserVersion, headless: true, args: GPU_ARGS[gpu] ?? [], webglRenderer: renderer };
      await browser.close();
    }
  } finally {
    vite.kill();
    games?.server.close();
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const out = resolve(root, args.out ?? `docs/benchmarks/emulators/run-${stamp}.json`);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify({ generated: new Date().toISOString(), seconds: SECONDS, environment: env, runs }, null, 2) + "\n");
  console.log(`\nWrote ${out}`);
  if (Object.keys(localNames).length) {
    // Local-only mapping of anonymous labels to files (gitignored directory).
    writeFileSync(join(localDir, "games.json"), JSON.stringify(localNames, null, 2));
  }
}

await main();
