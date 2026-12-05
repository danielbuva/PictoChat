// Production benchmark used by load-profile.mjs --benchmark. Each run starts in a fresh browser context.
const switches = ["phat", "dsi", "dsixl", "lite"];
const timeout = 120_000;

// The geometry-cache workloads require all final meshes to reach IndexedDB.
export function selectHighGeometry() {
  localStorage.setItem("dualscreen:graphics", JSON.stringify({ preset: "high", overrides: {} }));
}

/** Measure a fresh navigation or a return after priming the profile. */
export async function benchmarkPerceived(browser, base, renderBackend, repeats, {
  cpus = [1, 4, 6], profiles = ["fresh", "returning"], throughputs = [300, 25, 10],
} = {}) {
  for (const cpu of cpus) for (const mbps of throughputs) for (let run = 1; run <= repeats; run++) {
    for (const profile of profiles) {
      const context = await browser.newContext({ viewport: { width: 1100, height: 760 }, deviceScaleFactor: 1 });
      try {
        await context.addInitScript(observePerceivedPaints);
        if (profile === "returning") {
          await context.addInitScript(selectHighGeometry);
          const prime = await context.newPage();
          await openConsole(prime, base);
          await waitForSavedModels(prime, ["lite"]);
          // Returning users have stayed past the first draw. Give the optional
          // poster encoder and storage transaction time to finish too.
          await prime.waitForTimeout(750);
          await prime.evaluate(() => {
            // A returning profile has a saved 3D preference. A first visit
            // can use the default view without ever persisting it.
            const key = "dualscreen:v1";
            const { state = {}, version = 4 } = JSON.parse(localStorage.getItem(key) ?? "{}");
            localStorage.setItem(key, JSON.stringify({ state: { ...state, view: "3d" }, version }));
          });
          await prime.close();
        }
        const page = await context.newPage();
        const cdp = await context.newCDPSession(page);
        await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpu });
        await cdp.send("Network.enable");
        await cdp.send("Network.emulateNetworkConditions", {
          offline: false, latency: 30, downloadThroughput: mbps * 125_000, uploadThroughput: 5_000_000,
        });
        await openConsole(page, base);
        const backend = await renderBackend(page);
        await setConsoleMenu(page, true);
        await page.getByTestId("console-model-phat").click();
        await page.waitForFunction(() => window.__perceived.switchFinal > 0, null, { timeout });
        const metrics = await page.evaluate(() => {
          const marks = window.__perceived;
          const duration = (name) => Math.round(name);
          const longTasks = (start, end) => duration(marks.tasks.reduce((total, task) =>
            total + Math.max(0, Math.min(end, task.startTime + task.duration) - Math.max(start, task.startTime)), 0));
          const fcp = performance.getEntriesByName("first-contentful-paint")[0];
          if (!fcp) throw new Error("No first-contentful-paint entry");
          const poster = marks.poster && marks.poster < marks.firstLive;
          const policies = performance.getEntriesByName("console-geometry-policy");
          return {
            firstContentfulPaintMs: duration(fcp.startTime),
            firstConsoleMs: duration(poster ? marks.poster : marks.firstLive),
            firstConsole: poster ? marks.posterSource : marks.firstQuality,
            firstLiveMs: duration(marks.firstLive),
            firstLiveQuality: marks.firstQuality,
            finalModelMs: duration(marks.firstFinal),
            startupLongTaskMs: longTasks(0, marks.firstFinal),
            startupGeometry: policies.find((entry) => entry.detail.model === "lite")?.detail.source,
            switchFirstVisualMs: duration(marks.switchVisual - marks.switchStart),
            switchFirstQuality: marks.switchQuality,
            switchFinalModelMs: duration(marks.switchFinal - marks.switchStart),
            switchLongTaskMs: longTasks(marks.switchStart, marks.switchFinal),
            switchGeometry: policies.find((entry) => entry.detail.model === "phat")?.detail.source,
          };
        });
        console.log(JSON.stringify({ profile, cpu, mbps, rttMs: 30, run, backend, ...metrics }));
      } finally {
        await context.close();
      }
    }
  }
}

export async function openConsole(page, base) {
  const response = await page.goto(new URL("?s=PERF", base).href, { waitUntil: "commit" });
  if (!response?.ok()) throw new Error(`Scene navigation returned ${response?.status()}`);
  await page.waitForFunction(() => window.__perceived.firstFinal > 0, null, { timeout });
  return response;
}

export function observePerceivedPaints() {
  const marks = window.__perceived = { tasks: [] };
  new PerformanceObserver((list) => marks.tasks.push(...list.getEntries())).observe({ type: "longtask", buffered: true });
  if (PerformanceObserver.supportedEntryTypes.includes("element")) {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) if (entry.identifier === "console-poster" && entry.renderTime) {
        if (!marks.poster) {
          marks.poster = entry.renderTime;
          marks.posterLoad = entry.loadTime;
          marks.posterSource = entry.element?.getAttribute("src")?.startsWith("blob:") ? "saved-poster" : "stock-poster";
        }
      }
    }).observe({ type: "element", buffered: true });
  }
  document.addEventListener("click", (event) => {
    const model = event.target.closest?.('[data-testid^="console-model-"]')?.dataset.testid;
    if (model) {
      marks.switchStart = performance.now();
      marks.oldLid = scene?.model?.getObjectByName("Console lid");
    }
  }, { capture: true });
  const wrapped = new WeakSet();
  let scene;
  Object.defineProperty(window, "__scene", {
    get: () => scene,
    set(value) {
      scene = value;
      if (wrapped.has(value.gl)) return;
      wrapped.add(value.gl);
      const render = value.gl.render;
      value.gl.render = function (root, ...args) {
        render.call(this, root, ...args);
        if (root !== scene.scene) return;
        const lid = scene.model?.getObjectByName("Console lid");
        if (!lid) return;
        const quality = scene.quality ?? "final";
        // Rendering returns before presentation. Use the following frame boundary
        // consistently for both baseline and candidate, without a readback stall.
        requestAnimationFrame((now) => {
          if (!marks.firstLive) {
            marks.firstLive = now;
            marks.firstQuality = quality;
          }
          if (quality !== "preview") marks.firstFinal ??= now;
          if (marks.switchStart && lid !== marks.oldLid) {
            if (!marks.switchVisual) {
              marks.switchVisual = now;
              marks.switchQuality = quality;
            }
            if (quality !== "preview") marks.switchFinal ??= now;
          }
        });
      };
    },
  });
}

export async function benchmarkScene(page, base, renderBackend) {
  await page.addInitScript(selectHighGeometry);
  await page.addInitScript(() => {
    window.__sceneLongTasks = [];
    new PerformanceObserver((list) => window.__sceneLongTasks.push(...list.getEntries()))
      .observe({ type: "longtask", buffered: true });
  });
  const response = await page.goto(new URL("?s=PERF", base).href, { waitUntil: "commit" });
  if (!response.ok()) throw new Error(`Scene navigation returned ${response.status()}`);
  const cold = await loadResult(page);
  const backend = await renderBackend();
  const firstSwitch = await switchModels(page);
  const revisit = await switchModels(page);
  await waitForSavedModels(page);
  await page.reload({ waitUntil: "commit" });
  const warm = await loadResult(page);
  // Stage starts prefetch after 3 s and schedules work for three other models.
  await page.waitForTimeout(13_000);
  const prefetched = await switchModels(page);

  await page.evaluate(() => window.__dualscreen.system.powerOn("picturechat"));
  await page.waitForFunction(() => window.__dualscreen.getNet().status === "online", null, { timeout });
  await page.evaluate(() => {
    const { system } = window.__dualscreen;
    system.button("A", true);
    system.button("A", false);
  });
  await page.waitForFunction(() => window.__dualscreen.getNet().room === 0 && window.__dualscreen.system.wantsText, null, { timeout });
  // Let the last model swap, lid spring and camera framing settle before measuring idle.
  await page.waitForTimeout(5500);
  const idle = await frameSample(page, false);
  const drawing = await frameSample(page, true);
  return { backend, loadMs: { cold, warm }, switchMs: { firstSwitch, revisit, prefetched }, frames: { idle, drawing } };
}

async function loadResult(page) {
  await page.waitForFunction(() => window.__scene?.model?.getObjectByName("Console lid") && window.__scene.rendered !== false, null, { timeout });
  return page.evaluate(() => new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const toRenderedModel = performance.now();
      const longTaskMs = window.__sceneLongTasks.reduce((total, { duration }) => total + duration, 0);
      resolve({ toRenderedModel, longTaskMs });
    }));
  }));
}

async function switchModels(page) {
  await setConsoleMenu(page, true);
  const results = {};
  for (const model of switches) {
    await setConsoleMenu(page, true);
    await page.evaluate(() => {
      window.__sceneSwitch = { lid: window.__scene.model.getObjectByName("Console lid"), start: performance.now() };
    });
    await page.getByTestId(`console-model-${model}`).click();
    await page.waitForFunction(() => {
      const lid = window.__scene?.model?.getObjectByName("Console lid");
      return lid && lid !== window.__sceneSwitch.lid && window.__scene.rendered !== false;
    }, null, { timeout });
    results[model] = await page.evaluate(() => new Promise((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now() - window.__sceneSwitch.start)));
    }));
  }
  await setConsoleMenu(page, false);
  return results;
}

export async function setConsoleMenu(page, open) {
  const toggle = page.getByTestId("side-menu-toggle");
  if (await toggle.count() && await toggle.getAttribute("aria-expanded") !== String(open)) await toggle.click();
}

export async function waitForSavedModels(page, models = switches, database = "dualscreen-shapes") {
  await page.waitForFunction(async ({ models, database }) => {
    if (!(await indexedDB.databases()).some(({ name }) => name === database)) return false;
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(database);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      const keys = await new Promise((resolve, reject) => {
        const request = db.transaction("shapes").objectStore("shapes").getAllKeys();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      return models.every((model) => keys.some((key) => key.endsWith(`|manifest|${model}`)));
    } finally {
      db.close();
    }
  }, { models, database }, { polling: 250, timeout: 20_000 });
}

export async function frameSample(page, draw, durationMs = 4000, {
  minRenders = 0, maxDurationMs = durationMs, captureTrace = false,
} = {}) {
  return page.evaluate(({ draw, durationMs, minRenders, maxDurationMs, captureTrace }) => new Promise((resolve) => {
    const { gl, scene, model } = window.__scene;
    const { system } = window.__dualscreen;
    const originalRender = gl.render;
    const originalAutoReset = gl.info.autoReset;
    const uploads = { top: 0, bottom: 0 };
    const textures = new Map();
    model.traverse((object) => {
      const tex = object.material?.map;
      const screen = tex?.image?.dataset?.screen;
      if (!screen || textures.has(tex)) return;
      const originalUpdate = tex.onUpdate;
      textures.set(tex, originalUpdate);
      tex.onUpdate = (texture) => {
        uploads[screen]++;
        originalUpdate?.call(texture, texture);
      };
    });
    const frames = [];
    const trace = captureTrace ? { animationFrames: [], renderIntervalsMs: [] } : undefined;
    let previousRenderMs;
    let calls = 0;
    let triangles = 0;
    let renders = 0;
    // three defaults to resetting the counters after the shadow pass. Include it here.
    gl.info.autoReset = false;
    gl.render = function (renderScene, camera) {
      if (renderScene !== scene) return originalRender.call(this, renderScene, camera);
      if (trace) {
        const renderMs = performance.now();
        if (previousRenderMs !== undefined) trace.renderIntervalsMs.push(renderMs - previousRenderMs);
        previousRenderMs = renderMs;
      }
      gl.info.reset();
      originalRender.call(this, renderScene, camera);
      calls += gl.info.render.calls;
      triangles += gl.info.render.triangles;
      renders++;
    };
    const touch = (phase, x, y) => system.touch({ phase, x, y });
    requestAnimationFrame((start) => {
      let last = start;
      let x = 30;
      let y = 40;
      let previousRenders = 0;
      let previousTopUploads = 0;
      let previousBottomUploads = 0;
      if (draw) touch("down", x, y);
      const tick = (now) => {
        const intervalMs = now - last;
        frames.push(intervalMs);
        if (trace) {
          trace.animationFrames.push({
            intervalMs, renders: renders - previousRenders,
            topUploads: uploads.top - previousTopUploads, bottomUploads: uploads.bottom - previousBottomUploads,
          });
          previousRenders = renders;
          previousTopUploads = uploads.top;
          previousBottomUploads = uploads.bottom;
        }
        last = now;
        const elapsed = now - start;
        // Software rendering can need more wall time for the same number of actual draws.
        if (elapsed < durationMs || (renders < minRenders && elapsed < maxDurationMs)) {
          if (draw) {
            x += 2;
            if (x > 230) {
              touch("up", x, y);
              x = 30;
              y = y >= 64 ? 40 : y + 2;
              touch("down", x, y);
            } else touch("move", x, y);
            system.flushTouch();
          }
          requestAnimationFrame(tick);
          return;
        }
        if (draw) touch("up", x, y);
        gl.render = originalRender;
        gl.info.autoReset = originalAutoReset;
        for (const [texture, onUpdate] of textures) texture.onUpdate = onUpdate;
        frames.sort((a, b) => a - b);
        resolve({ fps: renders * 1000 / elapsed, elapsedMs: elapsed,
          p50Ms: frames[Math.ceil(frames.length * 0.5) - 1], p95Ms: frames[Math.ceil(frames.length * 0.95) - 1],
          drawsPerFrame: calls / renders, trianglesPerFrame: triangles / renders, renders, uploads, trace });
      };
      requestAnimationFrame(tick);
    });
  }), { draw, durationMs, minRenders, maxDurationMs, captureTrace });
}
