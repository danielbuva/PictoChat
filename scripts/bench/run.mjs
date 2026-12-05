import assert from "node:assert/strict";
import { fork, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import os from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import { chromium } from "@playwright/test";
import { register } from "tsx/esm/api";
import WebSocket from "ws";

if (!existsSync(new URL("../../server/src/main.ts", import.meta.url))) {
  console.error("Historical Node benchmark: run this script from commit b6918f0. For the local Worker use scripts/benchmark-private-relay.mjs (see docs/DEPLOYMENT.md).");
  process.exit(1);
}

const unregister = register();
const {
  COMPOSE_LINE_H, COMPOSE_W, PROTOCOL_VERSION, RATE_LIMIT_MESSAGES,
  RATE_LIMIT_WINDOW_MS, ROOM_COUNT, createBitmap, decodeBitmap, encodeBitmap, rleEncode,
  trimToLines,
} = await import("../../shared/src/index.ts");
unregister();

const root = fileURLToPath(new URL("../../", import.meta.url));
const base = "http://127.0.0.1:8920";
const loadClients = 200;
const loadSessions = 13;
const loadDuration = 30_000;
const loadInterval = 10_000;
const messageCount = 50;
const messageSpacing = Math.max(1700, Math.ceil(RATE_LIMIT_WINDOW_MS / RATE_LIMIT_MESSAGES) + 25);
const inkCount = 60;

function stats(values) {
  assert(values.length > 0);
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  return {
    n: values.length,
    mean: values.reduce((sum, value) => sum + value, 0) / values.length,
    median,
    p95: sorted[Math.ceil(sorted.length * 0.95) - 1],
  };
}

async function until(test, description, timeout = 10_000) {
  const deadline = performance.now() + timeout;
  do {
    if (await test()) return;
    await sleep(25);
  } while (performance.now() < deadline);
  throw new Error(`Timed out waiting for ${description}`);
}

async function build() {
  const child = spawn("npm", ["run", "build"], {
    cwd: root,
    stdio: ["ignore", process.stderr, process.stderr],
  });
  const [code] = await once(child, "exit");
  assert.equal(code, 0, "Production build failed");
}

async function requireFreePort() {
  const probe = createServer().listen(8920, "127.0.0.1");
  await once(probe, "listening");
  await new Promise((resolve, reject) => probe.close((error) => error ? reject(error) : resolve()));
}

function startServer(staticDir) {
  return fork("server/dist/main.js", {
    cwd: root,
    env: {
      ...process.env,
      PORT: "8920",
      STATIC_DIR: staticDir,
      MAX_CONN_PER_IP: String(loadClients + 1),
      MAX_CONNECTIONS: "5000",
      MAX_SESSIONS: "2000",
      MAX_SEATS: "4000",
      TRUST_PROXY: "",
      ALLOWED_ORIGINS: base,
    },
    execArgv: ["--import", fileURLToPath(new URL("server-metrics.mjs", import.meta.url))],
    stdio: ["ignore", process.stderr, process.stderr, "ipc"],
  });
}

async function waitForServer(server) {
  await until(async () => {
    assert.equal(server.exitCode, null, "Server exited during startup");
    try {
      const health = await fetch(`${base}/health`, { signal: AbortSignal.timeout(500) });
      return health.ok && (await health.json()).ok === true;
    } catch {
      return false;
    }
  }, "production server");
}

async function stopServer(server) {
  if (server.exitCode !== null || server.signalCode !== null) return;
  const exited = once(server, "exit");
  server.kill("SIGTERM");
  const killTimer = setTimeout(() => server.kill("SIGKILL"), 3000);
  try {
    await exited;
  } finally {
    clearTimeout(killTimer);
  }
}

async function sampleServer(server) {
  const response = once(server, "message", { signal: AbortSignal.timeout(3000) });
  server.send("benchmark-sample");
  const [sample] = await response;
  return sample;
}

function payload(bitmap) {
  const trimmed = trimToLines(bitmap);
  return { w: trimmed.w, h: trimmed.h, data: encodeBitmap(trimmed) };
}

function fixtures() {
  // A known vector verifies the 255-pixel run boundary and the ink transition.
  const vector = new Uint8Array(257);
  vector[256] = 1;
  assert.deepEqual([...rleEncode(vector)], [255, 0, 1, 0, 1, 1]);

  const onePixel = createBitmap();
  onePixel.px[5] = 1;

  const scribble = createBitmap();
  // Six diagonal segments, two horizontal pixels thick, spanning four lines.
  for (let x = 0; x <= 180; x++) {
    const y = 8 + Math.round((30 - Math.abs(x % 60 - 30)) * 1.55);
    scribble.px[y * COMPOSE_W + 34 + x] = 1;
    scribble.px[y * COMPOSE_W + 35 + x] = 1;
  }

  const dense = createBitmap();
  // An alternating fully inked checkerboard is deliberately hard for RLE.
  for (let y = 0; y < dense.h; y++) {
    for (let x = 0; x < dense.w; x++) dense.px[y * dense.w + x] = 1 + (x + y) % 2;
  }
  return {
    onePixel: payload(onePixel),
    examples: {
      "Empty one-liner": payload(createBitmap(COMPOSE_W, COMPOSE_LINE_H)),
      "Zigzag scribble": payload(scribble),
      "Dense two-colour checkerboard": payload(dense),
    },
  };
}

function payloadSizes(examples) {
  return Object.entries(examples).map(([fixture, { w, h, data }]) => {
    assert(decodeBitmap(data, w, h), `Invalid benchmark fixture: ${fixture}`);
    return {
      fixture, w, h,
      rleBytes: Buffer.from(data, "base64").length,
      base64Bytes: Buffer.byteLength(data),
      sendJsonBytes: Buffer.byteLength(JSON.stringify({ t: "send", id: "a".repeat(24), w, h, data })),
    };
  });
}

async function firstFrameProbe(page) {
  await page.addInitScript(() => {
    // Read before the browser clears the non-preserved WebGL drawing buffer.
    // Run just after each scheduled callback until the R3F render callback
    // produces visible geometry, then restore requestAnimationFrame.
    const raf = window.requestAnimationFrame;
    const probe = document.createElement("canvas");
    probe.width = 32;
    probe.height = 20;
    const ctx = probe.getContext("2d", { willReadFrequently: true });
    window.requestAnimationFrame = function (callback) {
      return raf.call(window, (timestamp) => {
        callback(timestamp);
        if (window.__benchFirstFrame) return;
        const canvas = document.querySelector("canvas[data-engine]");
        if (!canvas?.width || !canvas.height) return;
        ctx.clearRect(0, 0, probe.width, probe.height);
        ctx.drawImage(canvas, 0, 0, probe.width, probe.height);
        const pixels = ctx.getImageData(0, 0, probe.width, probe.height).data;
        // Compare central pixels with the top-left clear colour; blank and
        // uniformly cleared frames have no visible console geometry.
        if (pixels[3] !== 255) return;
        for (let y = 4; y < 16; y++) {
          for (let x = 8; x < 24; x++) {
            const i = (y * probe.width + x) * 4;
            if (pixels[i + 3] !== 255) continue;
            const delta = [0, 1, 2].reduce((max, k) => Math.max(max, Math.abs(pixels[i + k] - pixels[k])), 0);
            if (delta < 24) continue;
            window.__benchFirstFrame = { firstFrameMs: performance.now(), engine: canvas.dataset.engine };
            window.requestAnimationFrame = raf;
            return;
          }
        }
      });
    };
  });
}

function measureLoad(firstFrame = false) {
  const [navigation] = performance.getEntriesByType("navigation");
  const cutoff = firstFrame ? window.__benchFirstFrame.firstFrameMs : navigation.loadEventEnd;
  const bytes = { html: navigation.transferSize, js: 0, css: 0, other: 0 };
  const scripts = [];
  let encodedJs = 0;
  let decodedJs = 0;
  for (const entry of performance.getEntriesByType("resource")) {
    if (entry.startTime > cutoff) continue;
    const path = new URL(entry.name).pathname;
    const type = /\.(?:m?js)$/.test(path) ? "js" : path.endsWith(".css") ? "css" : "other";
    bytes[type] += entry.transferSize;
    if (type !== "js") continue;
    scripts.push(path);
    encodedJs += entry.encodedBodySize;
    decodedJs += entry.decodedBodySize;
  }
  return {
    bytes: { ...bytes, total: Object.values(bytes).reduce((a, b) => a + b, 0) },
    scripts: scripts.sort(),
    encodedJs,
    decodedJs,
    domContentLoadedMs: navigation.domContentLoadedEventEnd,
    loadMs: navigation.loadEventEnd,
  };
}

async function measure3d(browser, profile) {
  const context = await browser.newContext(profile.options);
  try {
    const page = await context.newPage();
    await firstFrameProbe(page);
    const response = await page.goto(base, { waitUntil: "load" });
    assert.equal(response.status(), 200);
    await page.waitForFunction(() => window.__benchFirstFrame, null, { timeout: 15_000 });

    const load = await page.evaluate(measureLoad);
    const firstFrameLoad = await page.evaluate(measureLoad, true);
    const scene = await page.evaluate(() => {
      const canvas = document.querySelector("canvas[data-engine]");
      const gl = canvas.getContext("webgl2") || canvas.getContext("webgl");
      const debug = gl.getExtension("WEBGL_debug_renderer_info");
      const renderer = gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
      return {
        ...window.__benchFirstFrame,
        canvas: { width: canvas.width, height: canvas.height },
        devicePixelRatio: devicePixelRatio,
        renderer,
      };
    });

    await page.evaluate(() => window.__dualscreen.system.powerOn("menu"));
    await sleep(1000);
    const frames = await page.evaluate(() => new Promise((resolve, reject) => {
      const deltas = [];
      let raf;
      const timeout = setTimeout(() => {
        cancelAnimationFrame(raf);
        reject(new Error("Timed out collecting 3D animation frames"));
      }, 15_000);
      raf = requestAnimationFrame((start) => {
        let last = start;
        const tick = (now) => {
          deltas.push(now - last);
          last = now;
          if (now - start >= 5000) {
            clearTimeout(timeout);
            resolve(deltas);
          } else {
            raf = requestAnimationFrame(tick);
          }
        };
        raf = requestAnimationFrame(tick);
      });
    }));
    return { profile: profile.name, load: { ...load, ...scene }, firstFrameLoad, frameMs: stats(frames) };
  } finally {
    await context.close();
  }
}

async function flatRoom(context, session, nickname) {
  const page = await context.newPage();
  await page.addInitScript((nickname) => {
    localStorage.setItem("dualscreen:v1", JSON.stringify({
      state: {
        profile: { nickname, color: 3, message: "", birthMonth: 1, birthDay: 1, configured: true },
        hardware: { model: "lite", shell: "polar-white", buttons: "default", stylus: "default", charm: null, strap: null },
        view: "flat",
      },
      version: 1,
    }));
  }, nickname);
  await page.goto(`${base}/?s=${session}`);
  await page.getByTestId("flat-bottom").waitFor({ timeout: 10_000 });
  await page.evaluate(() => {
    const { system } = window.__dualscreen;
    system.powerOn();
    system.launch("picturechat");
  });
  await page.waitForFunction(() => window.__dualscreen.getNet().status === "online", null, { timeout: 10_000 });
  await page.evaluate(() => {
    const { system } = window.__dualscreen;
    system.button("A", true);
    system.button("A", false);
  });
  await page.waitForFunction(
    () => window.__dualscreen.getNet().room === 0 && window.__dualscreen.system.wantsText,
    null, { timeout: 10_000 },
  );
  return page;
}

async function measureInk(page) {
  const canvas = page.getByTestId("flat-bottom");
  const box = await canvas.boundingBox();
  assert(box);
  // Use a fresh pixel for each move along a continuous thin-pen stroke.
  const y = 37;
  const move = (x) => page.mouse.move(box.x + (x + 0.5) * box.width / 256, box.y + (y + 0.5) * box.height / 192);
  await page.evaluate(() => {
    const source = window.__dualscreen.system.screens.bottom.canvas.getContext("2d");
    const target = document.querySelector('[data-testid="flat-bottom"]');
    window.__benchArmInk = ({ x, y }) => {
      const read = () => source.getImageData(x, y, 1, 1).data;
      window.__benchInkResult = new Promise((resolve, reject) => {
        const timeout = setTimeout(() => {
          document.removeEventListener("pointermove", onMove, true);
          reject(new Error(`Ink did not reach pixel ${x},${y}`));
        }, 2000);
        function onMove(event) {
          if (event.target !== target) return;
          document.removeEventListener("pointermove", onMove, true);
          const before = read();
          function poll() {
            const pixel = read();
            if (pixel.some((value, index) => value !== before[index])) {
              clearTimeout(timeout);
              resolve(performance.now() - event.timeStamp);
            } else if (performance.now() - event.timeStamp < 2000) {
              requestAnimationFrame(poll);
            }
          }
          requestAnimationFrame(poll);
        }
        // Sample before the canvas listener can synchronously present new ink.
        document.addEventListener("pointermove", onMove, true);
      });
      // Node does not retrieve the promise until after it sends the move.
      window.__benchInkResult.catch(() => {});
    };
  });
  await move(35);
  await page.mouse.down();
  const samples = [];
  try {
    for (let i = 0; i < inkCount; i++) {
      const x = 38 + i * 3;
      await page.evaluate((point) => window.__benchArmInk(point), { x, y });
      await move(x);
      samples.push(await page.evaluate(() => window.__benchInkResult));
    }
  } finally {
    await page.mouse.up();
  }
  return stats(samples);
}

async function captureTypedMessage(page) {
  return page.evaluate(() => {
    const { system, getNet } = window.__dualscreen;
    const net = getNet();
    const send = net.send;
    let payload;
    net.send = (w, h, data) => { payload = { w, h, data }; };
    try {
      for (const char of "Hello PictureChat!") system.text(char);
      system.text("\n");
      return payload;
    } finally {
      net.send = send;
    }
  });
}

async function measureMessages(sender, receiver, sample) {
  await receiver.evaluate(() => {
    window.__benchArrivals = new Map();
    window.__dualscreen.getNet().on((event) => {
      if (event.t === "message") window.__benchArrivals.set(event.msg.id, performance.timeOrigin + performance.now());
    });
  });
  const sent = [];
  for (let i = 0; i < messageCount; i++) {
    if (i > 0) await sleep(messageSpacing);
    sent.push(await sender.evaluate(({ w, h, data }) => {
      const net = window.__dualscreen.getNet();
      const at = performance.timeOrigin + performance.now();
      return { at, id: net.send(w, h, data) };
    }, sample));
  }
  const ids = sent.map(({ id }) => id);
  await receiver.waitForFunction((ids) => ids.every((id) => window.__benchArrivals.has(id)), ids, { timeout: 10_000 });
  const arrivals = await receiver.evaluate((ids) => ids.map((id) => window.__benchArrivals.get(id)), ids);
  return { spacingMs: messageSpacing, latencyMs: stats(arrivals.map((at, i) => at - sent[i].at)) };
}

async function browserBenchmarks(result, onePixel, examples) {
  const profiles = [
    { name: "Desktop", options: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 } },
    { name: "Mobile emulation", options: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true } },
  ];
  const configurations = [
    { name: "SwiftShader", args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] },
  ];
  if (os.platform() === "darwin") {
    configurations.push({ name: "Metal", args: ["--use-gl=angle", "--use-angle=metal", "--disable-software-rasterizer"] });
  }

  for (const configuration of configurations) {
    console.error(`Measuring 3D with ${configuration.name}`);
    const run = { ...configuration, viewports: [] };
    result.browsers.push(run);
    let browser;
    try {
      browser = await chromium.launch({ channel: "chromium", headless: true, args: run.args });
      run.version = browser.version();
      for (const profile of profiles) {
        try {
          run.viewports.push(await measure3d(browser, profile));
        } catch (error) {
          run.viewports.push({ profile: profile.name, error: error.message });
        }
      }

      // Flat view has no WebGL renderer. Run input/network once.
      if (configuration.name !== "SwiftShader") continue;
      const [senderContext, receiverContext] = await Promise.all([browser.newContext(), browser.newContext()]);
      const session = "browser-" + randomUUID().slice(0, 8);
      const sender = await flatRoom(senderContext, session, "Alice");
      result.flatLoad = await sender.evaluate(measureLoad);
      const typed = await captureTypedMessage(sender);
      assert(typed, "Typed text did not produce a send payload");
      examples["Typed Hello PictureChat!"] = typed;

      // The app clears the composer after sending; wait for it to repaint.
      await sender.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      console.error(`Measuring ${inkCount} flat-view pointer moves`);
      try {
        result.inkMs = await measureInk(sender);
      } catch (error) {
        result.inkError = error.message;
      }

      const receiver = await flatRoom(receiverContext, session, "Bob");
      await sender.waitForFunction(() => window.__dualscreen.getNet().members.length === 2, null, { timeout: 10_000 });
      console.error(`Measuring ${messageCount} browser messages, spaced at least ${messageSpacing} ms apart`);
      result.messages = await measureMessages(sender, receiver, onePixel);
    } catch (error) {
      run.error = error.message;
    } finally {
      await browser?.close();
    }
  }
}

async function measureServer(server, sample) {
  const idle = await sampleServer(server);
  const clients = [];
  const roomSizes = new Map();
  const pending = new Map();
  const latencies = [];
  const failures = [];
  let closing = false;

  function addClient(i) {
    const session = `load-${i % loadSessions}`;
    const room = Math.floor(i / loadSessions) % ROOM_COUNT;
    const key = `${session}/${room}`;
    roomSizes.set(key, (roomSizes.get(key) ?? 0) + 1);
    const socket = new WebSocket(`${base.replace("http", "ws")}/ws`, { origin: base });
    clients.push({ socket, key });
    return new Promise((resolve, reject) => {
      socket.on("error", (error) => {
        failures.push(error.message);
        reject(error);
      });
      socket.on("close", (code, reason) => {
        if (closing) return;
        const error = new Error(`Client ${i} closed (${code} ${reason})`);
        failures.push(error.message);
        reject(error);
      });
      socket.once("open", () => socket.send(JSON.stringify({
        t: "hello", v: PROTOCOL_VERSION, session, nickname: `Bench${i}`, color: 3,
      })));
      socket.on("message", (raw) => {
        const at = performance.now();
        const event = JSON.parse(raw);
        if (event.t === "welcome") socket.send(JSON.stringify({ t: "join", room }));
        if (event.t === "joined") resolve();
        if (event.t === "error" || event.t === "full") {
          const error = new Error(`Client ${i}: ${raw}`);
          failures.push(error.message);
          reject(error);
        }
        if (event.t !== "message") return;
        const sent = pending.get(event.msg.id);
        if (!sent || key !== sent.key || sent.seen.has(i)) {
          failures.push(`Unexpected delivery of ${event.msg.id} to client ${i}`);
          return;
        }
        sent.seen.add(i);
        if (sent.seen.size === roomSizes.get(key)) {
          pending.delete(event.msg.id);
          latencies.push(at - sent.at);
        }
      });
    });
  }

  try {
    const connected = Promise.all(Array.from({ length: loadClients }, (_, i) => addClient(i)));
    let timer;
    try {
      await Promise.race([
        connected,
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("Clients did not join")), 10_000); }),
      ]);
    } finally {
      clearTimeout(timer);
    }
    const start = await sampleServer(server);
    const startAt = performance.now();
    const pauseUntil = async (offset) => {
      const delay = startAt + offset - performance.now();
      if (delay > 0) await sleep(Math.ceil(delay));
    };

    const sendCount = loadClients * (loadDuration / loadInterval);
    const send = async () => {
      for (let i = 0; i < sendCount; i++) {
        await pauseUntil(i * loadInterval / loadClients);
        assert.equal(failures.length, 0, failures[0]);
        const { socket, key } = clients[i % loadClients];
        const id = `load-${i.toString().padStart(6, "0")}`;
        const frame = JSON.stringify({ t: "send", id, ...sample });
        pending.set(id, { at: performance.now(), key, seen: new Set() });
        socket.send(frame);
      }
    };
    const samples = [start];
    const sampleLoad = async () => {
      for (let offset = 1000; offset <= loadDuration; offset += 1000) {
        await pauseUntil(offset);
        samples.push(await sampleServer(server));
      }
    };
    await Promise.all([send(), sampleLoad()]);
    await until(() => pending.size === 0 || failures.length, "all fanouts", 3000);
    assert.equal(failures.length, 0, failures[0]);
    assert.equal(latencies.length, sendCount);

    const end = samples.at(-1);
    const cpuPercent = ({ cpuUs: { user, system }, nowMs }, begin) =>
      (user + system - begin.cpuUs.user - begin.cpuUs.system) / ((nowMs - begin.nowMs) * 10);
    return {
      clients: loadClients,
      sessions: loadSessions,
      rooms: roomSizes.size,
      durationMs: end.nowMs - start.nowMs,
      messages: sendCount,
      deliveries: clients.reduce((sum, { key }) => sum + roomSizes.get(key), 0) * (loadDuration / loadInterval),
      rssIdleBytes: idle.rssBytes,
      rssLoadedBytes: stats(samples.map(({ rssBytes }) => rssBytes)),
      cpuPercentOfOneCore: cpuPercent(end, start),
      peakSampleCpuPercentOfOneCore: Math.max(...samples.slice(1).map((end, i) => cpuPercent(end, samples[i]))),
      completeFanoutMs: stats(latencies),
    };
  } finally {
    closing = true;
    for (const { socket } of clients) socket.terminate();
  }
}

function markdown(result) {
  const fmt = (n) => n.toFixed(2);
  const rows = ["| Benchmark | Configuration | Result |", "| --- | --- | --- |"];
  const add = (metric, config, value) => rows.push(`| ${metric} | ${config} | ${value} |`);
  for (const browser of result.browsers) {
    for (const row of browser.viewports) {
      const config = `${browser.name}, ${row.profile}`;
      if (row.error) {
        add("3D", config, "Unavailable (see JSON)");
        continue;
      }
      const { bytes, firstFrameMs, domContentLoadedMs, loadMs } = row.load;
      add("Cold load", config,
        `${bytes.total} B (${bytes.html} HTML / ${bytes.js} JS / ${bytes.css} CSS / ${bytes.other} other); ` +
        `first frame ${fmt(firstFrameMs)} ms / DCL ${fmt(domContentLoadedMs)} ms / load ${fmt(loadMs)} ms`);
      add("JS through first 3D frame", config, `${row.firstFrameLoad.encodedJs} B encoded / ${row.firstFrameLoad.decodedJs} B decoded`);
      add("rAF intervals", config, `${fmt(row.frameMs.mean)} ms mean / ${fmt(row.frameMs.p95)} ms p95 (${row.frameMs.n})`);
    }
    if (browser.error) add("Browser", browser.name, "Error (see JSON)");
  }
  if (result.flatLoad) {
    const { bytes, encodedJs, decodedJs } = result.flatLoad;
    add("Cold load", "Flat view", `${bytes.total} B transferred; JS ${encodedJs} B encoded / ${decodedJs} B decoded`);
  }
  for (const [label, value] of [["Pointer move to ink", result.inkMs], ["Browser message", result.messages?.latencyMs]]) {
    add(label, "Flat view", value ? `${fmt(value.median)} ms median / ${fmt(value.p95)} ms p95 (${value.n})` : "Unavailable (see JSON)");
  }
  for (const row of result.payloads) {
    add("Payload", row.fixture, `${row.rleBytes} B RLE / ${row.base64Bytes} B Base64 / ${row.sendJsonBytes} B send JSON`);
  }
  if (result.server) {
    const { server } = result;
    const mib = (bytes) => fmt(bytes / 2 ** 20);
    add("Server RSS", `${server.clients} clients`,
      `${mib(server.rssIdleBytes)} MiB before load / ${mib(server.rssLoadedBytes.mean)} MiB mean / ${mib(server.rssLoadedBytes.p95)} MiB p95`);
    add("Server CPU", `${server.clients} clients`,
      `${fmt(server.cpuPercentOfOneCore)}% mean / ${fmt(server.peakSampleCpuPercentOfOneCore)}% peak of one core`);
    add("Complete fanout", `${server.messages} messages`,
      `${fmt(server.completeFanoutMs.median)} ms median / ${fmt(server.completeFanoutMs.p95)} ms p95`);
  } else {
    add("Server", `${loadClients} clients`, "Unavailable (see JSON)");
  }
  return rows.join("\n");
}

const result = {
  measuredAt: new Date().toISOString(),
  machine: {
    os: os.type(), version: os.version(), release: os.release(), arch: os.arch(),
    cpu: os.cpus()[0]?.model, logicalCpus: os.availableParallelism(), ramBytes: os.totalmem(),
  },
  node: process.version,
  rateLimit: { messages: RATE_LIMIT_MESSAGES, windowMs: RATE_LIMIT_WINDOW_MS },
  drawCalls: "Unavailable through the production test hook or canvas",
  browsers: [],
};
const { onePixel, examples } = fixtures();

await build();
await requireFreePort();
// Pin the client build for the duration so a build in another shell cannot
// replace the files between viewports. One server process runs both phases.
const staticDir = await mkdtemp(fileURLToPath(new URL(".client-build-", import.meta.url)));
let server;
const cleanup = async () => {
  if (server) await stopServer(server);
  await rm(staticDir, { recursive: true, force: true });
};
const interrupt = async (signal) => {
  await cleanup();
  process.exit(signal === "SIGINT" ? 130 : 143);
};
process.once("SIGINT", interrupt);
process.once("SIGTERM", interrupt);
try {
  await cp(join(root, "client", "dist"), staticDir, { recursive: true });
  server = startServer(staticDir);
  await waitForServer(server);
  const staticCheck = await fetch(base, { method: "HEAD", signal: AbortSignal.timeout(5000) });
  assert.equal(staticCheck.status, 200, "Built server did not serve the pinned client bundle");
  // Sample the server before Chromium is running and from a clean idle baseline.
  console.error(`Measuring ${loadClients} WebSocket clients for ${loadDuration / 1000} seconds`);
  try {
    result.server = await measureServer(server, onePixel);
  } catch (error) {
    result.serverError = error.message;
  }
  await browserBenchmarks(result, onePixel, examples);
} finally {
  await cleanup();
  process.removeListener("SIGINT", interrupt);
  process.removeListener("SIGTERM", interrupt);
}

result.payloads = payloadSizes(examples);
console.log(JSON.stringify(result, null, 2));
console.log("\n" + markdown(result));
const swiftShaderViewports = result.browsers[0].viewports;
if (!result.server || !result.inkMs || !result.messages || swiftShaderViewports.length !== 2 || swiftShaderViewports.some((v) => !v.frameMs)) {
  process.exitCode = 1;
}
