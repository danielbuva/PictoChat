// Measure the assembled High body. See docs/HARDWARE.md for sources and tolerances.
import { chromium } from "@playwright/test";
import { parseArgs } from "node:util";

const { positionals: [base = "http://127.0.0.1:9005"], values } = parseArgs({
  allowPositionals: true, options: { check: { type: "boolean" }, gpu: { type: "boolean" } },
});
// Millimetres in width, depth, thickness order. The LCD pair is width, height.
const reference = {
  phat: { body: [148.7, 84.7, 28.9], lcd: [61.44, 46.08] },
  lite: { body: [133, 73.9, 21.5], lcd: [61.4, 46.1] },
  dsi: { body: [137, 74.9, 18.9], lcd: [66, 49.5] },
  dsixl: { body: [161, 91.4, 21.2], lcd: [85.25, 63.94] },
};
const browser = await chromium.launch({ args: values.gpu
  ? ["--enable-gpu", ...(process.platform === "darwin" ? ["--use-gl=angle", "--use-angle=metal"] : [])]
  : ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
try {
  for (const [model, target] of Object.entries(reference)) {
    const page = await browser.newPage({ viewport: { width: 480, height: 320 }, reducedMotion: "reduce" });
    await page.addInitScript((model) => {
      localStorage.setItem("dualscreen:graphics", JSON.stringify({ preset: "high", overrides: {} }));
      localStorage.setItem("dualscreen:v1", JSON.stringify({ state: { hardware: { model }, view: "3d" }, version: 4 }));
    }, model);
    await page.goto(base);
    await page.waitForFunction(model => window.__dualscreen?.system.displayedModel === model
      && window.__scene?.rendered && window.__scene.quality === "final", model, { timeout: 120_000 });
    const measured = await page.evaluate(() => {
      const lid = window.__scene.model.getObjectByName("Console lid");
      const body = lid.parent;
      lid.rotation.x = 0;
      body.updateWorldMatrix(true, true);
      const toBody = body.matrixWorld.clone().invert();
      const min = body.position.clone().setScalar(Infinity);
      const max = body.position.clone().setScalar(-Infinity);
      const point = body.position.clone();
      const screens = window.__dualscreen.system.screens;
      const lcd = {};
      body.traverseVisible(mesh => {
        if (!mesh.isMesh) return;
        const geometry = mesh.geometry;
        const pos = geometry.getAttribute("position");
        const world = toBody.clone().multiply(mesh.matrixWorld);
        for (const name of ["top", "bottom"]) {
          if (mesh.material.map?.image !== screens[name].canvas) continue;
          // A PlaneGeometry begins top-left, top-right, bottom-left (one segment per axis).
          if (geometry.type !== "PlaneGeometry" || pos.count !== 4 || lcd[name]) throw Error("Unexpected LCD mesh");
          const corners = [0, 1, 2].map(i => point.fromBufferAttribute(pos, i).applyMatrix4(world).clone());
          lcd[name] = corners.slice(1).map(p => corners[0].distanceTo(p) * 10);
        }
        const index = geometry.index;
        const available = index?.count ?? pos.count;
        const groups = Array.isArray(mesh.material) ? geometry.groups : [{ start: 0, count: available }];
        const instances = mesh.isInstancedMesh ? mesh.count : 1;
        for (let n = 0; n < instances; n++) {
          const transform = world.clone();
          if (mesh.isInstancedMesh) {
            const instance = world.clone();
            mesh.getMatrixAt(n, instance);
            transform.multiply(instance);
          }
          for (const group of groups) {
            const material = Array.isArray(mesh.material) ? mesh.material[group.materialIndex] : mesh.material;
            // The screen assembly draws its physical glass at render order 2.
            const overlay = material?.transparent && !material.depthWrite && mesh.renderOrder !== 2;
            if (!material?.visible || overlay) continue;
            const first = Math.max(geometry.drawRange.start, group.start);
            const end = Math.min(available, geometry.drawRange.start + geometry.drawRange.count, group.start + group.count);
            for (let i = first; i < end; i++) {
              point.fromBufferAttribute(pos, index ? index.getX(i) : i).applyMatrix4(transform);
              min.min(point);
              max.max(point);
            }
          }
        }
      });
      if (!lcd.top || !lcd.bottom) throw Error("Expected two active LCDs");
      const size = max.sub(min).multiplyScalar(10);
      return { body: [size.x, size.z, size.y], ...lcd };
    });
    for (const [part, mm] of Object.entries(measured)) {
      const body = part === "body";
      const delta = mm.map((n, i) => n - (body ? target.body : target.lcd)[i]);
      const pass = delta.every(d => Number.isFinite(d) && Math.abs(d) <= (body ? 1 : 0.5));
      console.log(model, part, mm.map(n => n.toFixed(2)).join(" × "), "mm, delta", delta.map(n => n.toFixed(2)).join(" / "), pass ? "PASS" : "FAIL");
      if (values.check && !pass) process.exitCode = 1;
    }
    await page.close();
  }
} finally {
  await browser.close();
}
