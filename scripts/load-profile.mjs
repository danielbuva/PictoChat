// Profiles model load: CPU self-time by function while switching to each console model.
// node scripts/load-profile.mjs [baseUrl] [--gpu] [--each] [--inclusive] [--twice] [--all]
// Add --benchmark for load and rendering metrics, or --perceived for the CPU/network matrix.
// Narrow the matrix with --cpu=4 --profile=returning (or --profile=fresh).
import { chromium } from "@playwright/test";
import { setConsoleMenu } from "./scene-benchmark.mjs";
const args = process.argv.slice(2);
const base = args.find((arg) => !arg.startsWith("--")) ?? "http://localhost:5173";
const gpu = args.includes("--gpu");
const browser = await chromium.launch({ args: gpu
  ? ["--enable-gpu", ...(process.platform === "darwin" ? ["--use-gl=angle", "--use-angle=metal"] : [])]
  : ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
try {
  if (args.includes("--perceived")) {
    const { benchmarkPerceived } = await import("./scene-benchmark.mjs");
    const repeats = Number(args.find((arg) => arg.startsWith("--repeats="))?.split("=")[1] ?? 3);
    if (!Number.isSafeInteger(repeats) || repeats < 1) throw new Error("Expected a positive --repeats count");
    const cpuOption = args.find((arg) => arg.startsWith("--cpu="));
    const cpu = cpuOption && Number(cpuOption.slice("--cpu=".length));
    if (cpuOption && (!Number.isFinite(cpu) || Number(cpu) < 1)) throw new Error("Expected a CPU slowdown of at least 1");
    const profile = args.find((arg) => arg.startsWith("--profile="))?.slice("--profile=".length);
    if (profile !== undefined && profile !== "fresh" && profile !== "returning") throw new Error("Expected a fresh or returning profile");
    await benchmarkPerceived(browser, base, (page) => renderBackend(browser, page, gpu), repeats, {
      cpus: cpu ? [cpu] : undefined,
      profiles: profile ? [profile] : undefined,
    });
  } else {
    const page = await browser.newPage({ viewport: { width: 1100, height: 760 } });
    page.on("pageerror", (e) => console.error("pageerror:", e.message));
    await page.addInitScript(() => {
      if (sessionStorage.getItem("seeded")) return;
      sessionStorage.setItem("seeded", "1");
      localStorage.setItem("dualscreen:v1", JSON.stringify({ state: { profile: { nickname: "Tester", color: 4, message: "", birthMonth: 1, birthDay: 1, configured: true }, view: "3d" }, version: 4 }));
    });
    if (args.includes("--benchmark")) {
      const { benchmarkScene } = await import("./scene-benchmark.mjs");
      console.log(JSON.stringify(await benchmarkScene(page, base, () => renderBackend(browser, page, gpu)), null, 2));
    } else {
      await profileScene(browser, page, base, gpu);
    }
  }
} finally {
  await browser.close();
}

async function renderBackend(browser, page, gpu) {
  const details = await page.evaluate(() => {
    const gl = window.__scene.gl.getContext();
    const debug = gl.getExtension("WEBGL_debug_renderer_info");
    return { renderer: debug && gl.getParameter(debug.UNMASKED_RENDERER_WEBGL),
      vendor: debug && gl.getParameter(debug.UNMASKED_VENDOR_WEBGL),
      viewport: [innerWidth, innerHeight], dpr: devicePixelRatio };
  });
  if (gpu && (!details.renderer || /SwiftShader|llvmpipe|softpipe|software|lavapipe|WARP/i.test(details.renderer))) {
    throw new Error(`--gpu requested hardware WebGL, got ${details.renderer ?? "no unmasked renderer"}`);
  }
  return { browser: `Chromium ${browser.version()}`, ...details };
}

async function profileScene(browser, page, base, gpu) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Profiler.enable");
  await cdp.send("Profiler.setSamplingInterval", { interval: 200 });
  await cdp.send("Profiler.start");
  const t0 = Date.now();
  await page.goto(new URL("?s=PERF", base).href);
  await page.waitForFunction(() => window.__scene?.model?.getObjectByName("Console lid") && window.__scene.rendered !== false, null, { timeout: 120000 });
  console.log("initial load to model:", Date.now() - t0, "ms");
  console.log(await renderBackend(browser, page, gpu));
  const report = async (label) => {
    const { profile } = await cdp.send("Profiler.stop");
    const dt = profile.timeDeltas; const self = new Map();
    const byId = new Map(profile.nodes.map((n) => [n.id, n]));
    for (let i = 0; i < profile.samples.length; i++) {
      const n = byId.get(profile.samples[i]); const f = n.callFrame;
      const key = `${f.functionName || "(anon)"} ${f.url.split("/").slice(-1)[0].split("?")[0]}:${f.lineNumber + 1}`;
      self.set(key, (self.get(key) ?? 0) + (dt[i] ?? 0) / 1000);
    }
    if (process.argv.includes("--inclusive")) {
      // Inclusive time: each sample counts once for every distinct function on its stack.
      const parent = new Map(); for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
      self.clear();
      for (let i = 0; i < profile.samples.length; i++) {
        const seen = new Set();
        for (let id = profile.samples[i]; id !== undefined; id = parent.get(id)) {
          const f = byId.get(id).callFrame; if (!process.argv.includes("--all") && !f.url.includes("/src/")) continue;
          const key = `${f.functionName || "(anon)"} ${f.url.split("/").slice(-1)[0].split("?")[0]}:${f.lineNumber + 1}`;
          if (seen.has(key)) continue; seen.add(key);
          self.set(key, (self.get(key) ?? 0) + (dt[i] ?? 0) / 1000);
        }
      }
    }
    const top = [...self].sort((a, b) => b[1] - a[1]).slice(0, process.argv.includes("--inclusive") ? 45 : 25);
    console.log(`--- ${label}`); for (const [k, v] of top) console.log(v.toFixed(0).padStart(7), "ms", k);
    await cdp.send("Profiler.start");
  };
  await report("initial load");
  await setConsoleMenu(page, true);
  for (const model of process.argv.includes("--twice") ? ["phat", "dsi", "dsixl", "lite", "phat", "dsi", "dsixl", "lite"] : ["phat", "dsi", "dsixl", "lite"]) {
    await setConsoleMenu(page, true);
    const t = Date.now();
    await page.evaluate(() => { window.__perfOld = window.__scene.model.getObjectByName("Console lid"); });
    await page.getByTestId(`console-model-${model}`).click();
    await page.waitForFunction(() => { const l = window.__scene?.model?.getObjectByName("Console lid"); return l && l !== window.__perfOld && window.__scene.rendered !== false; }, null, { timeout: 120000 });
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    console.log(`switch to ${model}:`, Date.now() - t, "ms");
    if (process.argv.includes("--each")) await report(model);
  }
  await setConsoleMenu(page, false);
  await report("switches");
}
