// VITE_SCENE_HOOK=1 npm run build && PORT=8997 npm start
// node scripts/retained-model-benchmark.mjs http://localhost:8997 [repeats] [cpu-rate]
import { strict as assert } from "node:assert";
import { chromium } from "@playwright/test";

const base = process.argv[2] ?? "http://localhost:8997";
const repeats = Number(process.argv[3] ?? 3);
const cpuRate = Number(process.argv[4] ?? 1);
const browser = await chromium.launch({ args: ["--enable-gpu", "--enable-precise-memory-info",
  ...(process.platform === "darwin" ? ["--use-gl=angle", "--use-angle=metal"] : [])] });

function observe(hint) {
  Object.defineProperty(navigator, "deviceMemory", { value: hint });
  let frame = 0;
  requestAnimationFrame(function tick() { frame++; requestAnimationFrame(tick); });
  const probe = window.retentionProbe = { bytes: 0 };
  // Array and index buffer allocations on the actual context, including shared geometry.
  const proto = WebGL2RenderingContext.prototype;
  const allocate = proto.bufferData;
  const release = proto.deleteBuffer;
  const sizes = new WeakMap();
  proto.bufferData = function (target, ...args) {
    const result = allocate.call(this, target, ...args);
    if (target !== this.ARRAY_BUFFER && target !== this.ELEMENT_ARRAY_BUFFER) return result;
    const buffer = this.getParameter(target === this.ARRAY_BUFFER ? this.ARRAY_BUFFER_BINDING : this.ELEMENT_ARRAY_BUFFER_BINDING);
    const bytes = this.getBufferParameter(target, this.BUFFER_SIZE);
    probe.bytes += bytes - (sizes.get(buffer) ?? 0);
    sizes.set(buffer, bytes);
    return result;
  };
  proto.deleteBuffer = function (buffer) {
    probe.bytes -= sizes.get(buffer) ?? 0;
    sizes.delete(buffer);
    return release.call(this, buffer);
  };
  document.addEventListener("change", (event) => {
    if (event.target.getAttribute?.("aria-label") === "Console model") {
      probe.start = { id: event.target.value, frame, ms: performance.now() };
      probe.last = null;
    }
  }, true);
  let scene;
  let renderer;
  Object.defineProperty(window, "__scene", {
    get: () => scene,
    set(value) {
      scene = value;
      if (renderer === value.gl) return;
      renderer = value.gl;
      const render = renderer.render;
      renderer.render = function (...args) {
        render.apply(this, args);
        const start = probe.start;
        if (start && args[0] === scene.scene && scene.quality === "final" && window.__dualscreen.system.displayedModel === start.id) {
          probe.last = { id: start.id, frames: frame - start.frame, ms: +(performance.now() - start.ms).toFixed(2) };
          probe.start = null;
        }
      };
    },
  });
}

async function run(hint, repeat) {
  const context = await browser.newContext({ viewport: { width: 1100, height: 760 }, deviceScaleFactor: 1 });
  try {
    await context.addInitScript(observe, hint);
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpuRate });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(base);
    await page.waitForFunction(() => window.__scene?.rendered, null, { timeout: 60_000 });
    const renderer = await page.evaluate(() => {
      const gl = window.__scene.gl.getContext();
      return gl.getParameter(gl.getExtension("WEBGL_debug_renderer_info").UNMASKED_RENDERER_WEBGL);
    });
    const select = async (id) => {
      await page.getByLabel("Console model").selectOption(id);
      await page.waitForFunction((id) => window.retentionProbe.last?.id === id, id, { timeout: 60_000 });
      return page.evaluate(() => window.retentionProbe.last);
    };
    const memory = async () => {
      await cdp.send("HeapProfiler.collectGarbage");
      const { usedSize, backingStorageSize } = await cdp.send("Runtime.getHeapUsage");
      return { heapBytes: usedSize, backingStorageBytes: backingStorageSize,
        gpuGeometryBytes: await page.evaluate(() => window.retentionProbe.bytes) };
    };
    const lid = () => page.evaluate(() => window.__scene.model.getObjectByName("Console lid").uuid);
    const screens = () => page.evaluate(() => {
      const textures = new Set();
      window.__scene.model.traverse((node) => {
        const texture = node.material?.map;
        if (texture?.image?.dataset?.screen) textures.add(texture.uuid);
      });
      return [...textures].sort();
    });
    const lite = await lid();
    const lcds = await screens();
    assert.equal(lcds.length, 2);
    // Let startup imports, IDB writes and renderer disposal finish in every profile.
    await page.waitForTimeout(5000);
    const initial = await memory();
    await select("phat");
    const phat = await lid();
    await page.waitForTimeout(5000);
    const pair = await memory();
    const revisit = await select("lite");
    assert.equal(await lid() === lite, hint === 8, "DS Lite retention policy");
    assert.deepEqual(await screens(), lcds);
    const secondRevisit = await select("phat");
    assert.equal(await lid() === phat, hint === 8, "original DS retention policy");
    const secondLite = await select("lite");
    if (hint === 8) {
      for (const result of [revisit, secondRevisit, secondLite]) assert.equal(result.frames, 1, "next-frame retained draw");
    }
    // Visiting a third console displaces the previous spare.
    await select("dsi");
    await select("phat");
    assert.notEqual(await lid(), phat, "third model evicts the old spare");
    assert.deepEqual(await screens(), lcds);
    if (hint === 8 && repeat === 1) await checkParkedControls(page, select, lid);
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ repeat, deviceMemoryGiB: hint, chromium: browser.version(), renderer, cpuRate,
      initial, pair, revisit, secondRevisit, secondLite }));
  } finally {
    await context.close();
  }
}

async function checkParkedControls(page, select, lid) {
  await page.waitForTimeout(1000);
  // Begin a real off-canvas-tracked button hold, then select another model before release.
  const point = await page.evaluate(() => {
    const { model, gl, camera } = window.__scene;
    const button = model.getObjectsByProperty("isMesh", true).find((mesh) => mesh.userData.button === "A");
    const v = button.getWorldPosition(button.position.clone()).project(camera);
    const rect = gl.domElement.getBoundingClientRect();
    return { x: rect.left + (v.x + 1) * rect.width / 2, y: rect.top + (1 - v.y) * rect.height / 2 };
  });
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  assert.equal(await page.evaluate(() => window.__dualscreen.system.heldButtons.has("A")), true, "live A button picked");
  const parkedId = await lid();
  await page.evaluate(() => {
    // Instrument the actual meshes so a hidden R3F pick would be observed directly.
    window.parkedPicks = 0;
    window.__scene.model.getObjectByName("Console lid").parent.traverse((node) => {
      const raycast = node.raycast;
      node.raycast = function (...args) {
        window.parkedPicks++;
        return raycast.apply(this, args);
      };
    });
  });
  await select("lite");
  assert.equal(await page.evaluate(() => window.__dualscreen.system.heldButtons.has("A")), false, "park cancels hold");
  await page.mouse.up();
  await page.evaluate(() => { window.parkedPicks = 0; });
  await page.mouse.click(point.x, point.y);
  assert.equal(await page.evaluate(() => window.parkedPicks), 0, "parked meshes receive no picking");

  // Selecting two already-loaded consoles in the same turn must leave the latest one active.
  await page.evaluate(() => {
    const picker = document.querySelector('select[aria-label="Console model"]');
    for (const id of ["dsi", "phat"]) {
      picker.value = id;
      picker.dispatchEvent(new Event("change", { bubbles: true }));
    }
  });
  await page.waitForFunction(() => window.retentionProbe.last?.id === "phat", null, { timeout: 60_000 });
  assert.equal(await lid(), parkedId, "rapid selection recovers the last displayed body");
  await select("lite");
  await page.evaluate(() => {
    const canvas = window.__scene.gl.domElement;
    const ext = window.__scene.gl.getContext().getExtension("WEBGL_lose_context");
    canvas.addEventListener("webglcontextlost", () => setTimeout(() => ext.restoreContext(), 150), { once: true });
    canvas.addEventListener("webglcontextrestored", () => { window.contextWasRestored = true; }, { once: true });
    ext.loseContext();
  });
  await page.waitForFunction(() => window.contextWasRestored && window.__scene.rendered, null, { timeout: 60_000 });
  await select("phat");
  assert.notEqual(await lid(), parkedId, "lost contexts discard the parked body");
}

try {
  for (let repeat = 1; repeat <= repeats; repeat++) {
    for (const hint of repeat % 2 ? [2, 8] : [8, 2]) await run(hint, repeat);
  }
} finally {
  await browser.close();
}
