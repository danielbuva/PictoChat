// Renders every console model from fixed angles, for comparing against the
// real hardware. Needs the Vite dev server (the scene hook is dev-only):
//   (cd client && npx vite --port 5199) &
//   node scripts/model-views.mjs http://localhost:5199 out/dir [models]
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";

const [base = "http://localhost:5199", outDir = "model-views", only] = process.argv.slice(2);
const MODELS = only ? only.split(",") : ["lite", "phat", "dsi", "dsixl"];
// Directions from the console's centre (front = +Z, up = +Y).
const OPEN = { plan: [0, 1, 0.04], front: [0, 0.85, 1], hinge: [0, 0.2, 1], left: [-1, 0.3, 0.15], right: [1, 0.3, 0.15], rear: [0, 0.35, -1] };
const CLOSED = { top: [0, 1, 0.12], frontEdge: [0, 0.18, 1], rearEdge: [0, 0.18, -1], leftEdge: [-1, 0.18, 0], rightEdge: [1, 0.18, 0] };

mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 1100, height: 760 }, deviceScaleFactor: 1 });
page.on("pageerror", (e) => console.error("pageerror:", e.message));
await page.addInitScript(() => {
  if (sessionStorage.getItem("seeded")) return;
  sessionStorage.setItem("seeded", "1");
  localStorage.setItem("pictochat:v1", JSON.stringify({ state: { profile: { nickname: "Tester", color: 4, message: "", birthMonth: 1, birthDay: 1, configured: true }, view: "3d" }, version: 4 }));
});
await page.goto(`${base}/?s=VIEWS`);
await page.waitForFunction(() => window.__scene?.model && window.__pictochat);
await page.evaluate(() => { const s = window.__pictochat.system; if (s.power === "off") s.powerOn(); s.launch("menu"); });
await page.getByRole("button", { name: "Inspect" }).click();

async function frame(dir) {
  await page.evaluate((dir) => {
    const { model, camera, controls } = window.__scene;
    // Bounding box without importing three: walk world-space vertices of mesh bounds.
    model.updateWorldMatrix(true, true);
    let min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    model.traverse((o) => {
      if (!o.isMesh || !o.visible || !o.geometry) return;
      o.geometry.computeBoundingBox?.();
      const b = o.geometry.boundingBox;
      if (!b) return;
      for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) {
        const p = o.localToWorld(b.min.clone().set(x, y, z));
        min = [Math.min(min[0], p.x), Math.min(min[1], p.y), Math.min(min[2], p.z)];
        max = [Math.max(max[0], p.x), Math.max(max[1], p.y), Math.max(max[2], p.z)];
      }
    });
    const c = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
    const r = Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2;
    const len = Math.hypot(...dir);
    const dist = (r / Math.sin((camera.fov * Math.PI) / 360)) * 1.02;
    controls.target.set(...c);
    camera.position.set(c[0] + (dir[0] / len) * dist, c[1] + (dir[1] / len) * dist, c[2] + (dir[2] / len) * dist);
    camera.lookAt(...c);
    controls.update();
  }, dir);
  await page.waitForTimeout(700);
}

for (const model of MODELS) {
  await page.getByLabel("Console model").selectOption(model);
  await page.waitForTimeout(1200);
  const lidButton = () => page.getByRole("button", { name: /lid/i }).first();
  if ((await lidButton().textContent())?.includes("Open")) await lidButton().click();
  await page.waitForTimeout(1200);
  for (const [name, dir] of Object.entries(OPEN)) {
    await frame(dir);
    await page.screenshot({ path: `${outDir}/${model}-${name}.png` });
  }
  await lidButton().click(); // close
  await page.waitForTimeout(1500);
  for (const [name, dir] of Object.entries(CLOSED)) {
    await frame(dir);
    await page.screenshot({ path: `${outDir}/${model}-${name}.png` });
  }
  await lidButton().click(); // open again for the next model
  await page.waitForTimeout(800);
}
await browser.close();
