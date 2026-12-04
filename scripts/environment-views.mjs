// Use a production build made with VITE_SCENE_HOOK=1.
import { chromium } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

const [url = "http://127.0.0.1:9005", output = "environment-views"] = process.argv.slice(2);
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ args: ["--enable-gpu", ...(process.platform === "darwin" ? ["--use-gl=angle", "--use-angle=metal"] : [])] });
const results = [], timings = [];
async function timeScene(page, preset, room) {
  const sample = await page.evaluate(async () => {
    const { gl, scene, camera } = window.__scene;
    const ctx = gl.getContext(), ext = ctx.getExtension("EXT_disjoint_timer_query_webgl2");
    if (!ext) return { supported: false };
    const debug = ctx.getExtension("WEBGL_debug_renderer_info");
    const renderer = debug && ctx.getParameter(debug.UNMASKED_RENDERER_WEBGL);
    const shot = camera.clone();
    shot.position.set(9, 29, 34);
    shot.lookAt(0, -0.8, -1.4);
    shot.updateProjectionMatrix();
    for (let i = 0; i < 4; i++) gl.render(scene, shot);
    const ms = [];
    for (let i = 0; i < 31; i++) {
      const query = ctx.createQuery();
      ctx.beginQuery(ext.TIME_ELAPSED_EXT, query);
      gl.render(scene, shot);
      ctx.endQuery(ext.TIME_ELAPSED_EXT);
      ctx.flush();
      const started = performance.now();
      while (!ctx.getQueryParameter(query, ctx.QUERY_RESULT_AVAILABLE)) {
        if (performance.now() - started > 5000) throw Error("GPU timer stalled");
        await new Promise(requestAnimationFrame);
      }
      const disjoint = ctx.getParameter(ext.GPU_DISJOINT_EXT);
      const elapsed = ctx.getQueryParameter(query, ctx.QUERY_RESULT) / 1e6;
      ctx.deleteQuery(query);
      if (!disjoint && elapsed > 0) ms.push(elapsed);
    }
    if (!ms.length) return { supported: false };
    ms.sort((a, b) => a - b);
    return { renderer, pixels: [ctx.drawingBufferWidth, ctx.drawingBufferHeight], samples: ms.length,
      medianMs: ms[Math.floor(ms.length / 2)], p95Ms: ms[Math.ceil(ms.length * 0.95) - 1] };
  });
  timings.push({ preset, room, ...sample });
}
try {
  for (const preset of ["high", "low"]) {
    const page = await browser.newPage({ viewport: { width: 1100, height: 760 }, reducedMotion: "reduce", colorScheme: "light" });
    await page.addInitScript(preset => {
      localStorage.setItem("dualscreen:graphics", JSON.stringify({ preset, overrides: {} }));
      localStorage.setItem("dualscreen:v1", JSON.stringify({ state: { hardware: { model: "lite", shell: "polar-white" }, view: "3d", profile: {
        nickname: "Tester", color: 4, message: "", birthMonth: 1, birthDay: 1, configured: true,
      } }, version: 4 }));
    }, preset);
    await page.goto(url);
    await page.waitForFunction(() => window.__scene?.rendered, undefined, { timeout: 120_000 });
    await page.evaluate(() => {
      const system = window.__dualscreen.system;
      system.now = () => new Date(2026, 0, 15, 12, 34);
      if (system.power === "off") system.powerOn("menu");
      system.launch("menu"); system.frame(1, 0); system.activeApp.frame = () => false;
    });
    await timeScene(page, preset, "minimal");
    await page.getByRole("button", { name: "Graphics", exact: true }).click();
    await page.getByText("Environments", { exact: true }).click();
    for (const room of ["desk", "bedroom"]) {
      await page.getByRole("combobox", { name: "Scene", exact: true }).selectOption(room);
      for (const daylight of preset === "low" ? ["day"] : ["day", "sunset", "night"]) {
        await page.getByRole("combobox", { name: "Lighting", exact: true }).selectOption(daylight);
        const name = room === "desk" ? "Writing desk" : "Bedroom";
        await page.waitForFunction(({ name, daylight }) => {
          const scene = window.__scene.scene;
          return scene.getObjectByName(name) && scene.environmentIntensity === ({ day: 0.68, sunset: 0.36, night: 0.11 })[daylight] && scene.background.getHexString() === ({ day: "d9e5e7", sunset: "dab3a1", night: "29374c" })[daylight];
        }, { name, daylight });
        const { image, stats } = await page.evaluate(({ name, room }) => {
          const { gl, scene, camera } = window.__scene;
          const shot = camera.clone();
          shot.position.set(...(room === "desk" ? [12, 27, 31] : [9, 29, 34]));
          shot.lookAt(0, -0.8, -1.4); shot.updateProjectionMatrix();
          gl.render(scene, shot);
          const group = scene.getObjectByName(name), textures = new Set();
          let meshes = 0, triangles = 0, geometryBytes = 0, textureBytes = 0, shadowCasters = 0;
          group.traverse(o => {
            if (!o.isMesh) return;
            meshes++; if (o.castShadow) shadowCasters++;
            const g = o.geometry;
            triangles += (g.index?.count ?? g.attributes.position.count) / 3;
            for (const attr of Object.values(g.attributes)) geometryBytes += attr.array.byteLength;
            geometryBytes += g.index?.array.byteLength ?? 0;
            if (o.material.map) textures.add(o.material.map);
          });
          for (const tex of textures) {
            let w = tex.image.width, h = tex.image.height;
            for (;;) {
              textureBytes += w * h * 4;
              if (!tex.generateMipmaps || (w === 1 && h === 1)) break;
              w = Math.max(1, w >> 1); h = Math.max(1, h >> 1);
            }
          }
          return { image: gl.domElement.toDataURL("image/png").split(",")[1],
            stats: { meshes, triangles, geometryBytes, textures: textures.size, textureBytes, shadowCasters } };
        }, { name, room });
        if (daylight === "day") await timeScene(page, preset, room);
        results.push({ preset, room, daylight, ...stats });
        await writeFile(join(output, `${room}-${daylight}-${preset}.png`), Buffer.from(image, "base64"));
      }
    }
    await page.close();
  }
} finally { await browser.close(); }
await writeFile(join(output, "geometry.json"), JSON.stringify(results, null, 2) + "\n");
await writeFile(join(output, "gpu.json"), JSON.stringify(timings, null, 2) + "\n");
console.table(results);
console.table(timings);
