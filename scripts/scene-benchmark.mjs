// Production benchmark used by load-profile.mjs --benchmark. Each run starts in a fresh browser context.
const switches = ["phat", "dsi", "dsixl", "lite"];
const timeout = 120_000;

export async function benchmarkScene(page, base, renderBackend) {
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

  await page.evaluate(() => window.__pictochat.system.powerOn("pictochat"));
  await page.waitForFunction(() => window.__pictochat.getNet().status === "online", null, { timeout });
  await page.evaluate(() => {
    const { system } = window.__pictochat;
    system.button("A", true);
    system.button("A", false);
  });
  await page.waitForFunction(() => window.__pictochat.getNet().room === 0 && window.__pictochat.system.wantsText, null, { timeout });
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
  const results = {};
  for (const model of switches) {
    await page.evaluate(() => {
      window.__sceneSwitch = { lid: window.__scene.model.getObjectByName("Console lid"), start: performance.now() };
    });
    await page.getByLabel("Console model").selectOption(model);
    await page.waitForFunction(() => {
      const lid = window.__scene?.model?.getObjectByName("Console lid");
      return lid && lid !== window.__sceneSwitch.lid && window.__scene.rendered !== false;
    }, null, { timeout });
    results[model] = await page.evaluate(() => new Promise((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now() - window.__sceneSwitch.start)));
    }));
  }
  return results;
}

async function waitForSavedModels(page) {
  await page.waitForFunction(async (models) => {
    if (!(await indexedDB.databases()).some(({ name }) => name === "pictochat-shapes")) return false;
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("pictochat-shapes");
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
  }, switches, { polling: 250, timeout: 20_000 });
}

async function frameSample(page, draw) {
  return page.evaluate((draw) => new Promise((resolve) => {
    const { gl, scene, model } = window.__scene;
    const { system } = window.__pictochat;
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
    let calls = 0;
    let triangles = 0;
    let renders = 0;
    // three defaults to resetting the counters after the shadow pass. Include it here.
    gl.info.autoReset = false;
    gl.render = function (renderScene, camera) {
      if (renderScene !== scene) return originalRender.call(this, renderScene, camera);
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
      if (draw) touch("down", x, y);
      const tick = (now) => {
        frames.push(now - last);
        last = now;
        if (now - start < 4000) {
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
        resolve({ fps: renders * 1000 / (now - start), p95Ms: frames[Math.ceil(frames.length * 0.95) - 1],
          drawsPerFrame: calls / renders, trianglesPerFrame: triangles / renders, renders, uploads });
      };
      requestAnimationFrame(tick);
    });
  }), draw);
}
