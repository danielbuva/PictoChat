// Compare worker and main-thread geometry in the instrumented production build.
import { chromium, webkit } from "@playwright/test";
const base = process.argv[2] ?? "http://127.0.0.1:8804";
for (const engine of [chromium, webkit]) {
  const browser = await engine.launch(engine === chromium && process.platform === "darwin"
    ? { args: ["--enable-gpu", "--use-gl=angle", "--use-angle=metal"] } : {});
  try {
    const page = await browser.newPage({ viewport: { width: 1100, height: 760 } });
    // The flat view keeps the browser's UI alive while isolating geometry preparation from GPU uploads.
    await page.addInitScript(() => localStorage.setItem("dualscreen:v1", JSON.stringify({ state: { view: "flat" }, version: 4 })));
    await page.goto(new URL("?s=WORKER", base).href);
    await page.waitForFunction(() => typeof window.__checkGeometryWorker === "function");
    for (const source of ["baked", "procedural"]) for (const model of ["lite", "phat", "dsi", "dsixl"]) {
      const result = await page.evaluate(({ model, source }) => window.__checkGeometryWorker(model, source), { model, source });
      console.log(JSON.stringify({ engine: engine.name(), version: browser.version(), ...result }));
    }
  } finally {
    await browser.close();
  }
}
