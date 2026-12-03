// Profiles model load: CPU self-time by function while switching to each console model.
// node scripts/load-profile.mjs [baseUrl] [--gpu]
import { chromium } from "@playwright/test";
const base = process.argv[2] ?? "http://localhost:5173";
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 1100, height: 760 } });
page.on("pageerror", (e) => console.error("pageerror:", e.message));
await page.addInitScript(() => {
  if (sessionStorage.getItem("seeded")) return;
  sessionStorage.setItem("seeded", "1");
  localStorage.setItem("pictochat:v1", JSON.stringify({ state: { profile: { nickname: "Tester", color: 4, message: "", birthMonth: 1, birthDay: 1, configured: true }, view: "3d" }, version: 4 }));
});
const cdp = await page.context().newCDPSession(page);
await cdp.send("Profiler.enable");
await cdp.send("Profiler.setSamplingInterval", { interval: 200 });
await cdp.send("Profiler.start");
const t0 = Date.now();
await page.goto(new URL("?s=PERF", base).href);
await page.waitForFunction(() => window.__scene?.model?.getObjectByName("Console lid"), null, { timeout: 120000 });
console.log("initial load to model:", Date.now() - t0, "ms");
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
for (const model of process.argv.includes("--twice") ? ["phat", "dsi", "dsixl", "lite", "phat", "dsi", "dsixl", "lite"] : ["phat", "dsi", "dsixl", "lite"]) {
  const t = Date.now();
  await page.evaluate(() => { window.__perfOld = window.__scene.model.getObjectByName("Console lid"); });
  await page.getByLabel("Console model").selectOption(model);
  await page.waitForFunction(() => { const l = window.__scene?.model?.getObjectByName("Console lid"); return l && l !== window.__perfOld; }, null, { timeout: 120000 });
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  console.log(`switch to ${model}:`, Date.now() - t, "ms");
  if (process.argv.includes("--each")) await report(model);
}
await report("switches");
await browser.close();
