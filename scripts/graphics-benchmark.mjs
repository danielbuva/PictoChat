// Production build with VITE_SCENE_HOOK=1. Use the same simulated network and CPU for every preset.
import { chromium } from "@playwright/test";
import { frameSample } from "./scene-benchmark.mjs";

const base = process.argv[2] ?? "http://localhost:9000";
const repeats = Number(process.argv[3] ?? 3);
if (!Number.isInteger(repeats) || repeats < 1) throw new Error("Expected a positive repeat count");
const presets = ["auto", "high", "medium", "low"];
const browser = await chromium.launch({ args: ["--enable-gpu", ...(process.platform === "darwin" ? ["--use-gl=angle", "--use-angle=metal"] : [])] });
try {
  for (let run = 0; run < repeats; run++) {
    for (let offset = 0; offset < presets.length; offset++) {
      const preset = presets[(offset + run) % presets.length];
      const context = await browser.newContext({ viewport: { width: 1100, height: 760 }, deviceScaleFactor: 2, serviceWorkers: "block" });
      try {
        const page = await context.newPage();
        const cdp = await context.newCDPSession(page);
        await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
        await cdp.send("Network.enable");
        await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 30, downloadThroughput: 20_000_000 / 8, uploadThroughput: 5_000_000 / 8 });
        await page.addInitScript((preset) => localStorage.setItem("dualscreen:graphics", JSON.stringify({ preset, overrides: {} })), preset);
        await page.goto(new URL("?s=GRAPHICS", base).href, { waitUntil: "commit" });
        await page.waitForFunction(() => window.__scene?.rendered === true, null, { timeout: 60_000 });
        const usableMs = await page.evaluate(() => performance.now());
        await page.evaluate(() => window.__dualscreen.system.powerOn("picturechat"));
        await page.waitForFunction(() => window.__dualscreen.getNet().status === "online");
        await page.evaluate(() => {
          const { system } = window.__dualscreen;
          system.button("A", true);
          system.button("A", false);
        });
        await page.waitForFunction(() => window.__dualscreen.getNet().room === 0 && window.__dualscreen.system.wantsText);
        await page.waitForTimeout(5500);
        const idle = await frameSample(page, false);
        const drawing = await frameSample(page, true);
        const renderer = await page.evaluate(() => {
          const { gl, quality } = window.__scene;
          const context = gl.getContext();
          const debug = context.getExtension("WEBGL_debug_renderer_info");
          return { gpu: debug && context.getParameter(debug.UNMASKED_RENDERER_WEBGL), detail: quality, dpr: gl.getPixelRatio(),
            shadows: gl.shadowMap.enabled, antialias: context.getContextAttributes().antialias,
            heapBytes: performance.memory?.usedJSHeapSize };
        });
        console.log(JSON.stringify({ run, preset, usableMs, idle, drawing, renderer }));
      } finally { await context.close(); }
    }
  }
} finally { await browser.close(); }
