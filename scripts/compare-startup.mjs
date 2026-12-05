// Startup-only diagnostic. The release workflow continues to time the complete runtime workload.
import { chromium } from "@playwright/test";
import { parseArgs } from "node:util";
import { writeFile } from "node:fs/promises";
import { observeGeometryMemory, openProfile, runtimeEnvironment, startupMetrics } from "./runtime-profile.mjs";
import { observePerceivedPaints, openConsole, waitForSavedModels } from "./scene-benchmark.mjs";

const { positionals, values } = parseArgs({ allowPositionals: true, options: {
  gpu: { type: "boolean" }, pairs: { type: "string", default: "10" }, out: { type: "string" },
} });
const count = Number(values.pairs);
if (positionals.length !== 2 || !Number.isInteger(count) || count < 1) throw Error("Pass the reference and candidate URLs and a positive --pairs count.");
const software = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"];
const hardware = ["--enable-gpu", ...(process.platform === "darwin" ? ["--use-gl=angle", "--use-angle=metal"] : [])];
const browser = await chromium.launch({ args: values.gpu ? hardware : software });
const samples = [];

async function visit(base) {
  const context = await browser.newContext({
    viewport: runtimeEnvironment.viewport, deviceScaleFactor: runtimeEnvironment.deviceScaleFactor,
    colorScheme: "light", serviceWorkers: "block", reducedMotion: "reduce",
  });
  try {
    await context.addInitScript(observePerceivedPaints);
    await context.addInitScript(observeGeometryMemory);
    async function navigation(page) {
      await openProfile(page, base, 1);
      const metrics = await startupMetrics(page);
      const details = await page.evaluate(() => {
        const { firstLive, firstQuality, poster, posterSource } = window.__perceived;
        const gl = window.__scene.gl.getContext();
        const ext = gl.getExtension("WEBGL_debug_renderer_info");
        return { source: poster && poster < firstLive ? posterSource : firstQuality,
          renderer: ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) };
      });
      if (!details.renderer || Boolean(values.gpu) === /SwiftShader|llvmpipe|softpipe|WARP/i.test(details.renderer)) throw Error("Unexpected renderer: " + details.renderer);
      return { ...metrics, ...details };
    }
    const fresh = await context.newPage();
    const cold = await navigation(fresh);
    await fresh.evaluate(() => {
      const key = "dualscreen:v1";
      const { state = {}, version = 4 } = JSON.parse(localStorage.getItem(key) ?? "{}");
      localStorage.setItem(key, JSON.stringify({ state: { ...state, view: "3d" }, version }));
      localStorage.setItem("dualscreen:graphics", JSON.stringify({ preset: "high", overrides: {} }));
    });
    if (await fresh.evaluate(() => window.__scene.quality === "low")) {
      await openConsole(fresh, base);
      await fresh.waitForFunction(() => window.__scene.quality === "final" && window.__scene.rendered);
    }
    await waitForSavedModels(fresh, ["lite"]);
    await fresh.waitForTimeout(750);
    await fresh.close();
    const returning = await context.newPage();
    const warm = await navigation(returning);
    if (await returning.evaluate(() => window.__scene.quality !== "final")) throw Error("Missing returning High model");
    return { cold, warm };
  } finally { await context.close(); }
}

try {
  for (let i = 0; i < count; i++) {
    const keys = i % 2 === 0 ? [0, 1] : [1, 0];
    const pair = {};
    for (const index of keys) pair[index ? "candidate" : "reference"] = await visit(positionals[index]);
    samples.push(pair);
    console.log(i + 1, JSON.stringify(pair));
  }
  if (values.out) await writeFile(values.out, JSON.stringify({ settings: runtimeEnvironment, browser: browser.version(), samples }, null, 2) + "\n");
} finally { await browser.close(); }
