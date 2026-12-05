import { fileURLToPath } from "node:url";
import { frameSample, observePerceivedPaints, openConsole, setConsoleMenu, waitForSavedModels } from "./scene-benchmark.mjs";

const timeout = 90_000;
export const runtimeEnvironment = { viewport: { width: 800, height: 600 }, deviceScaleFactor: 1, downloadMbps: 25, rttMs: 30 };
export const runtimeWorkload = { minRenders: 20, maxDurationMs: 50_000 };
const homebrew = fileURLToPath(new URL("../tests/fixtures/roms/dist/stress-3d.nds", import.meta.url));

/** Count allocated vertex and index buffer bytes without synchronous GPU readbacks. */
export function observeGeometryMemory() {
  const prototype = WebGL2RenderingContext.prototype;
  const original = {
    bindBuffer: prototype.bindBuffer,
    bindVertexArray: prototype.bindVertexArray,
    bufferData: prototype.bufferData,
    deleteBuffer: prototype.deleteBuffer,
  };
  const contexts = new WeakMap();
  const buffers = new WeakMap();
  function track(context) {
    let state = contexts.get(context);
    if (!state) {
      state = { array: null, vao: null, defaultIndex: null, index: new WeakMap(), bytes: 0 };
      contexts.set(context, state);
    }
    return state;
  }
  prototype.bindVertexArray = function (vao) {
    track(this).vao = vao;
    return original.bindVertexArray.call(this, vao);
  };
  prototype.bindBuffer = function (target, buffer) {
    const state = track(this);
    if (target === this.ARRAY_BUFFER) state.array = buffer;
    if (target === this.ELEMENT_ARRAY_BUFFER) {
      if (state.vao) state.index.set(state.vao, buffer);
      else state.defaultIndex = buffer;
    }
    return original.bindBuffer.call(this, target, buffer);
  };
  prototype.bufferData = function (target, data, usage, offset, length) {
    const result = original.bufferData.apply(this, arguments);
    const state = track(this);
    const index = state.vao ? state.index.get(state.vao) : state.defaultIndex;
    const buffer = target === this.ARRAY_BUFFER ? state.array : target === this.ELEMENT_ARRAY_BUFFER ? index : null;
    if (!buffer || data == null) return result;
    const elementBytes = data.BYTES_PER_ELEMENT ?? 1;
    const bytes = typeof data === "number" ? data : length ? length * elementBytes : data.byteLength - (offset ?? 0) * elementBytes;
    state.bytes += bytes - (buffers.get(buffer)?.bytes ?? 0);
    buffers.set(buffer, { state, bytes });
    return result;
  };
  prototype.deleteBuffer = function (buffer) {
    const owner = buffers.get(buffer);
    if (owner) owner.state.bytes -= owner.bytes;
    buffers.delete(buffer);
    return original.deleteBuffer.call(this, buffer);
  };
  window.__runtimeGeometryBytes = (context) => contexts.get(context)?.bytes ?? 0;
}

async function readMemory(page, cdp) {
  await cdp.send("HeapProfiler.collectGarbage");
  const heap = await cdp.send("Runtime.getHeapUsage");
  if (!Number.isFinite(heap.usedSize) || !Number.isFinite(heap.backingStorageSize)) throw new Error("CDP heap data is unavailable");
  const geometryBytes = await page.evaluate(() => window.__runtimeGeometryBytes(window.__scene.gl.getContext()));
  if (!Number.isFinite(geometryBytes) || geometryBytes <= 0) throw new Error("No tracked GPU geometry allocations");
  return { jsHeapBytes: heap.usedSize, backingStorageBytes: heap.backingStorageSize, geometryBytes };
}

export async function startupMetrics(page) {
  return page.evaluate(() => {
    const marks = window.__perceived;
    const fcp = performance.getEntriesByName("first-contentful-paint")[0];
    if (!fcp) throw new Error("No first-contentful-paint event");
    const posterWasFirst = marks.poster && marks.poster < marks.firstLive;
    const navigation = performance.getEntriesByType("navigation")[0];
    const entryUrl = document.querySelector('script[type="module"][src]')?.src;
    const entryScript = entryUrl && performance.getEntriesByName(entryUrl, "resource")[0];
    const network = (entry) => ({
      startMs: entry.startTime,
      requestStartMs: entry.requestStart,
      responseStartMs: entry.responseStart,
      responseEndMs: entry.responseEnd,
      transferBytes: entry.transferSize,
      deliveryType: entry.deliveryType ?? null,
    });
    return {
      fcpMs: fcp.startTime,
      firstConsoleMs: posterWasFirst ? marks.poster : marks.firstLive,
      firstConsoleSource: posterWasFirst ? marks.posterSource : marks.firstQuality,
      posterMs: marks.poster || null,
      firstLiveMs: marks.firstLive,
      firstLiveQuality: marks.firstQuality,
      finalModelMs: marks.firstFinal,
      diagnostics: {
        navigation: navigation ? {
          ...network(navigation),
          domInteractiveMs: navigation.domInteractive || null,
          domContentLoadedMs: navigation.domContentLoadedEventEnd || null,
        } : null,
        entryScript: entryScript ? network(entryScript) : null,
        posterLoadMs: marks.posterLoad || null,
        longTasks: marks.tasks.filter(({ startTime }) => startTime < marks.firstFinal)
          .map(({ startTime, duration }) => ({ startMs: startTime, durationMs: duration })),
      },
    };
  });
}

export async function openProfile(page, base, cpu) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpu });
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", {
    offline: false, latency: runtimeEnvironment.rttMs,
    downloadThroughput: runtimeEnvironment.downloadMbps * 125_000, uploadThroughput: 5_000_000,
  });
  await openConsole(page, base);
  return cdp;
}

async function openChat(page, progress) {
  progress("connecting to private relay");
  await page.evaluate(() => window.__dualscreen.system.powerOn(window.__dualscreenChatAppId ?? "picturechat"));
  await page.waitForFunction(() => window.__dualscreen.getNet().status === "online", null, { timeout });
  progress("joining private room");
  await page.evaluate(() => {
    const { system } = window.__dualscreen;
    system.button("A", true);
    system.button("A", false);
  });
  await page.waitForFunction(() => window.__dualscreen.getNet().room === 0 && window.__dualscreen.system.wantsText, null, { timeout });
}

async function bootHomebrew(page, progress) {
  progress("inserting homebrew cartridge");
  await page.evaluate(() => window.__dualscreen.system.launch("menu"));
  const games = page.getByTestId("games-chip");
  const cards = page.getByRole("dialog", { name: "Your game cards", exact: true });
  const insert = cards.getByTestId("games-insert");
  await setConsoleMenu(page, true);
  // Native Enter runs the same handlers without waiting for pointer stability across frames.
  await games.waitFor({ state: "visible", timeout });
  await games.press("Enter");
  await cards.getByTestId("games-file").setInputFiles(homebrew);
  await insert.waitFor({ state: "visible", timeout });
  await insert.press("Enter");
  await page.waitForFunction(() => Boolean(window.__dualscreen.system.cartridge), null, { timeout });
  progress("starting homebrew");
  await games.press("Enter");
  await cards.waitFor({ state: "hidden", timeout });
  await setConsoleMenu(page, false);
  await page.evaluate(() => window.__dualscreen.system.launch("game"));
  await page.waitForFunction(() => window.__dualscreen.app?.state?.phase === "running" && window.__dualscreen.app.core.stats().frames >= 30, null, { timeout });
}

async function coreThroughput(page, durationMs) {
  return page.evaluate(async (durationMs) => {
    const { core } = window.__dualscreen.app;
    const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    try {
      core.setSpeed(0);
      await sleep(300);
      await core.runnerStats(true);
      await sleep(durationMs);
      const { frames, wallMs } = await core.runnerStats(true);
      const fps = frames * 1000 / wallMs;
      if (!Number.isFinite(fps) || fps <= 0) throw new Error("No emulator frames measured");
      return fps;
    } finally {
      core.setSpeed(1);
    }
  }, durationMs);
}

async function sceneMetrics(page, cdp, durationMs, progress) {
  progress("checking renderer and retained memory");
  const renderer = await page.evaluate(() => {
    const gl = window.__scene.gl.getContext();
    const debug = gl.getExtension("WEBGL_debug_renderer_info");
    return debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : "";
  });
  if (!renderer) throw new Error("No WebGL renderer identifier");
  const memory = await readMemory(page, cdp);
  progress("sampling idle frames");
  const idle = await frameSample(page, false, durationMs);
  await openChat(page, progress);
  // Let the room's initial screen presentation settle before timing drawing.
  await page.waitForTimeout(1500);
  const observedWorkload = { ...runtimeWorkload, captureTrace: true };
  progress("sampling drawing frames");
  const drawing = await frameSample(page, true, durationMs, observedWorkload);
  if (drawing.renders < runtimeWorkload.minRenders || drawing.uploads.bottom === 0) {
    throw new Error(`Insufficient drawing workload: ${drawing.renders} renders, ${drawing.uploads.bottom} touch-screen uploads in ${Math.round(drawing.elapsedMs)} ms`);
  }
  await bootHomebrew(page, progress);
  progress("sampling gameplay frames");
  const gameplay = await frameSample(page, false, durationMs, observedWorkload);
  if (gameplay.renders < runtimeWorkload.minRenders || gameplay.uploads.top === 0 || gameplay.uploads.bottom === 0) {
    throw new Error(`Insufficient gameplay workload: ${gameplay.renders} renders, ${JSON.stringify(gameplay.uploads)} screen uploads in ${Math.round(gameplay.elapsedMs)} ms`);
  }
  progress("measuring emulator throughput");
  const unthrottledFps = await coreThroughput(page, durationMs);
  return {
    renderer, memory,
    frames: {
      idleP50Ms: idle.p50Ms, drawingP50Ms: drawing.p50Ms, gameplayP50Ms: gameplay.p50Ms,
      idleP95Ms: idle.p95Ms, drawingP95Ms: drawing.p95Ms, gameplayP95Ms: gameplay.p95Ms,
    },
    // Keep the measured work with the timings so a slower sample can be compared at the same draw load.
    drawingWorkload: {
      elapsedMs: drawing.elapsedMs,
      renders: drawing.renders,
      uploads: drawing.uploads,
      drawsPerFrame: drawing.drawsPerFrame,
      trianglesPerFrame: drawing.trianglesPerFrame,
      trace: drawing.trace,
    },
    gameplayWorkload: {
      elapsedMs: gameplay.elapsedMs,
      renders: gameplay.renders,
      uploads: gameplay.uploads,
      drawsPerFrame: gameplay.drawsPerFrame,
      trianglesPerFrame: gameplay.trianglesPerFrame,
      trace: gameplay.trace,
    },
    core: { unthrottledFps },
  };
}

/** One fresh default and one returning profile, followed by fixed-High scene workloads. */
export async function measureRuntime(browser, base, { cpu, durationMs, referenceBrowser }, progress) {
  progress("opening browser context");
  const context = await browser.newContext({
    viewport: runtimeEnvironment.viewport, deviceScaleFactor: runtimeEnvironment.deviceScaleFactor, colorScheme: "light",
    serviceWorkers: "block", reducedMotion: "reduce",
  });
  try {
    if (referenceBrowser) {
      await context.addInitScript(({ debugGlobal, chatApp }) => {
        if (debugGlobal !== "__dualscreen") {
          Object.defineProperty(window, "__dualscreen", { get: () => window[debugGlobal] });
        }
        window.__dualscreenChatAppId = chatApp;
      }, referenceBrowser);
    }
    await context.addInitScript(observePerceivedPaints);
    await context.addInitScript(observeGeometryMemory);
    progress("loading fresh console");
    const fresh = await context.newPage();
    await openProfile(fresh, base, cpu);
    const cold = await startupMetrics(fresh);
    progress("priming returning profile");
    const freshQuality = await fresh.evaluate(() => window.__scene.quality);
    await fresh.evaluate(({ profileKey, graphicsKey }) => {
      const { state = {}, version = 4 } = JSON.parse(localStorage.getItem(profileKey) ?? "{}");
      localStorage.setItem(profileKey, JSON.stringify({ state: { ...state, view: "3d" }, version }));
      localStorage.setItem(graphicsKey, JSON.stringify({ preset: "high", overrides: {} }));
    }, referenceBrowser ?? { profileKey: "dualscreen:v1", graphicsKey: "dualscreen:graphics" });
    if (freshQuality === "low") {
      await openConsole(fresh, base);
      await fresh.waitForFunction(() => window.__scene.quality === "final" && window.__scene.rendered, null, { timeout });
    }
    await waitForSavedModels(fresh, ["lite"], referenceBrowser?.geometryDatabase);
    // Let the poster capture finish before priming the return, as in the perceived benchmark.
    await fresh.waitForTimeout(750);
    await fresh.close();

    progress("loading returning console");
    const returning = await context.newPage();
    const cdp = await openProfile(returning, base, cpu);
    const warm = await startupMetrics(returning);
    if (await returning.evaluate(() => window.__scene.quality) !== "final") {
      throw new Error("The returning profile did not load the final High model");
    }
    progress("switching to original DS");
    await setConsoleMenu(returning, true);
    await returning.getByLabel("Console model").selectOption("phat");
    await returning.waitForFunction(() => window.__perceived.switchFinal > 0, null, { timeout });
    await setConsoleMenu(returning, false);
    const modelSwitch = await returning.evaluate(() => {
      const { switchStart, switchVisual, switchFinal } = window.__perceived;
      return { firstVisualMs: switchVisual - switchStart, finalMs: switchFinal - switchStart };
    });
    // Test retained memory at the same phase, after queued buffer disposals and model work.
    await returning.waitForTimeout(4500);
    const { renderer, ...scene } = await sceneMetrics(returning, cdp, durationMs, progress);
    progress("closing browser context");
    return { renderer, cold, warm, modelSwitch, ...scene };
  } finally {
    await context.close();
  }
}
