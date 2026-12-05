// Run against a production diagnostic build created with VITE_SCENE_HOOK=1.
import { setConsoleMenu } from "./scene-benchmark.mjs";
import { strict as assert } from "node:assert";
import { chromium, webkit } from "@playwright/test";

const url = process.argv[2] ?? "http://127.0.0.1:9005";
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch(engine === chromium ? { args: ["--enable-gpu", ...(process.platform === "darwin" ? ["--use-gl=angle", "--use-angle=metal"] : [])] } : {});
  try {
    const page = await browser.newPage({ viewport: { width: 1080, height: 760 }, reducedMotion: "no-preference" });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.addInitScript(() => {
      localStorage.setItem("dualscreen:graphics", JSON.stringify({ preset: "low", overrides: {} }));
      window.pulses = [];
      window.bands = [];
      const connect = BiquadFilterNode.prototype.connect;
      BiquadFilterNode.prototype.connect = function(...args) {
        window.bands.push(Math.round(this.frequency.value));
        return Reflect.apply(connect, this, args);
      };
      Object.defineProperty(navigator, "vibrate", { value: value => {
        window.pulses.push({ value, time: performance.now() }); return true;
      } });
    });
    await page.goto(url);
    await page.waitForFunction(() => window.__scene?.rendered, undefined, { timeout: 60_000 });
    const position = async (control) => page.evaluate(control => {
      const { model, camera, controls, gl } = window.__scene;
      const nodes = [];
      model.traverse(o => { if (o.userData.control === control || o.userData.button === control) nodes.push(o); });
      const part = nodes.at(-1);
      if (!part) throw Error("Missing " + control);
      // Look at the physical right edge. The outermost face of both the switch and stylus points +X.
      const box = part.geometry;
      box.computeBoundingBox();
      const center = box.boundingBox.getCenter(part.position.clone());
      if (control !== "A") center.x = box.boundingBox.max.x;
      const point = part.localToWorld(center);
      const side = point.clone();
      if (control === "A") side.set(0, 1, 0); else side.set(1, 0, 0);
      side.transformDirection(model.matrixWorld);
      const eye = point.clone().addScaledVector(side, 18);
      eye.y += 0.15; eye.z += 1;
      controls.target.copy(point);
      camera.position.copy(eye); controls.update(); camera.updateMatrixWorld();
      const p = point.project(camera), rect = gl.domElement.getBoundingClientRect();
      return { x: rect.left + (p.x + 1) * rect.width / 2, y: rect.top + (1 - p.y) * rect.height / 2 };
    }, control);
    for (const [control, expected] of [["power", 9], ["stylus", 5], ["stylus", 5]]) {
      const before = await page.evaluate(() => window.pulses.length);
      const p = await position(control);
      await page.mouse.move(p.x, p.y);
      await page.mouse.down();
      assert.equal(await page.evaluate(() => window.pulses.length), before, control + " fired while held");
      const released = await page.evaluate(() => performance.now());
      await page.mouse.up();
      await page.waitForFunction(before => window.pulses.length > before, before, { timeout: 8000 });
      const events = await page.evaluate(before => window.pulses.slice(before), before);
      assert.deepEqual(events.map(e => e.value), [expected]);
      const ms = Math.round(events[0].time - released);
      if (control === "stylus") assert.ok(ms >= 100, "The stylus cue preceded its slide");
      console.log(engine.name(), control, "one simulated pulse", ms, "ms after release");
    }
    assert.equal(await page.evaluate(() => window.__dualscreen.system.power), "on");
    for (const [model, frequency] of [["phat", 1909], ["dsi", 2300], ["dsixl", 2047]]) {
      await page.evaluate(() => { window.previousLid = window.__scene.model.getObjectByName("Console lid"); });
      await setConsoleMenu(page, true);
      await page.getByLabel("Console model").selectOption(model);
      await setConsoleMenu(page, false);
      await page.waitForFunction(() => window.__scene.rendered && window.__scene.model.getObjectByName("Console lid") !== window.previousLid);
      const p = await position("A");
      const before = await page.evaluate(() => window.pulses.length);
      await page.mouse.click(p.x, p.y);
      assert.deepEqual(await page.evaluate(before => window.pulses.slice(before).map(e => e.value), before), [6]);
      assert.equal(await page.evaluate(() => window.bands.at(-1)), frequency);
      console.log(engine.name(), model, "A button", frequency, "Hz", "one simulated pulse");
    }
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
}
