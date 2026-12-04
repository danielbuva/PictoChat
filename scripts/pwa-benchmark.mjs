// Build with VITE_SCENE_HOOK=1, start the server, then run this with Playwright Chromium.
import { chromium } from "@playwright/test";
import { observePerceivedPaints, openConsole, selectHighGeometry, waitForSavedModels } from "./scene-benchmark.mjs";

const base = process.argv[2] ?? "http://localhost:8787/";
const args = ["--enable-gpu", ...(process.platform === "darwin" ? ["--use-gl=angle", "--use-angle=metal"] : [])];
const browser = await chromium.launch({ args });
try {
  for (let sample = 1; sample <= 3; sample++) {
    // Alternate run order to reduce bias from browser and GPU warm-up.
    const modes = sample % 2 ? ["block", "allow"] : ["allow", "block"];
    for (const serviceWorkers of modes) {
      const context = await browser.newContext({ serviceWorkers, viewport: { width: 1100, height: 760 }, deviceScaleFactor: 1 });
      try {
        await context.addInitScript(observePerceivedPaints);
        await context.addInitScript(selectHighGeometry);
        const prime = await context.newPage();
        await openConsole(prime, base);
        await waitForSavedModels(prime, ["lite"]);
        if (serviceWorkers === "allow") {
          await prime.waitForFunction(async () => {
            const name = (await caches.keys()).find((key) => key.startsWith("dualscreen:offline:"));
            const requests = name && await (await caches.open(name)).keys();
            return requests && requests.some((request) => /console-lite-\w+\.meshbin$/.test(request.url));
          });
        }
        await prime.evaluate(() => {
          const key = "dualscreen:v1";
          const { state = {}, version = 4 } = JSON.parse(localStorage.getItem(key) ?? "{}");
          localStorage.setItem(key, JSON.stringify({ state: { ...state, view: "3d" }, version }));
        });
        await prime.waitForTimeout(1000);
        await prime.close();

        const page = await context.newPage();
        const cdp = await context.newCDPSession(page);
        await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
        await cdp.send("Network.enable");
        await cdp.send("Network.emulateNetworkConditions", {
          offline: false, latency: 30, downloadThroughput: 3_125_000, uploadThroughput: 5_000_000,
        });
        const response = await openConsole(page, base);
        const fromServiceWorker = response.fromServiceWorker();
        if (fromServiceWorker !== (serviceWorkers === "allow")) throw new Error("Unexpected navigation cache source");
        const metrics = await page.evaluate(() => {
          const fcp = performance.getEntriesByName("first-contentful-paint")[0];
          const navigation = performance.getEntriesByType("navigation")[0];
          const gl = window.__scene.gl.getContext();
          const debug = gl.getExtension("WEBGL_debug_renderer_info");
          return {
            firstContentfulPaintMs: Math.round(fcp.startTime),
            finalModelMs: Math.round(window.__perceived.firstFinal),
            documentTransferBytes: navigation.transferSize,
            renderer: debug && gl.getParameter(debug.UNMASKED_RENDERER_WEBGL),
          };
        });
        console.log(JSON.stringify({ sample, serviceWorkers, fromServiceWorker, ...metrics }));
      } finally {
        await context.close();
      }
    }
  }
} finally {
  await browser.close();
}
