// Hashes every mesh's geometry and material settings for each console model, so a
// performance change can be checked to leave the scene bit-for-bit identical.
// node scripts/scene-fingerprint.mjs [baseUrl] > out.json
import { chromium } from "@playwright/test";
const base = process.argv.slice(2).find((a) => !a.startsWith("--")) ?? "http://localhost:5173";
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 900, height: 640 } });
page.on("pageerror", (e) => console.error("pageerror:", e.message));
await page.addInitScript(() => {
  if (sessionStorage.getItem("seeded")) return;
  sessionStorage.setItem("seeded", "1");
  localStorage.setItem("dualscreen:v1", JSON.stringify({ state: { profile: { nickname: "Tester", color: 4, message: "", birthMonth: 1, birthDay: 1, configured: true }, view: "3d" }, version: 4 }));
});
await page.goto(new URL("?s=PRINT", base).href);
await page.waitForFunction(() => window.__scene?.model?.getObjectByName("Console lid") && window.__scene.rendered !== false, null, { timeout: 120000 });
const result = {};
const warm = process.argv.includes("--warm");
if (process.argv.includes("--prefetched")) {
  // Visit every model so each stores its shapes, then reload and give the background
  // prefetch time: the switches below then use shapes read back from storage.
  for (const model of ["phat", "dsi", "dsixl", "lite"]) {
    await page.evaluate(() => { window.__fpOld = window.__scene.model.getObjectByName("Console lid"); });
    await page.getByLabel("Console model").selectOption(model);
    await page.waitForFunction(() => { const l = window.__scene?.model?.getObjectByName("Console lid"); return l && l !== window.__fpOld && window.__scene.rendered !== false; }, null, { timeout: 120000 });
    await page.evaluate(() => new Promise((r) => setTimeout(r, 5000)));
  }
  await page.reload();
  await page.waitForFunction(() => window.__scene?.model?.getObjectByName("Console lid") && window.__scene.rendered !== false, null, { timeout: 120000 });
  await page.evaluate(() => new Promise((r) => setTimeout(r, 10000)));
}
for (const model of ["phat", "dsi", "dsixl", "lite"]) {
  await page.evaluate(() => { window.__fpOld = window.__scene.model.getObjectByName("Console lid"); });
  await page.getByLabel("Console model").selectOption(model);
  await page.waitForFunction(() => { const l = window.__scene?.model?.getObjectByName("Console lid"); return l && l !== window.__fpOld && window.__scene.rendered !== false; }, null, { timeout: 120000 });
  await page.evaluate(() => new Promise((r) => setTimeout(r, 3000)));
  if (warm) {
    // Let the idle save run, then reload: the scene now comes from stored shapes.
    await page.evaluate(() => new Promise((r) => setTimeout(r, 5000)));
    await page.reload();
    await page.waitForFunction(() => window.__scene?.model?.getObjectByName("Console lid") && window.__scene.rendered !== false, null, { timeout: 120000 });
    await page.evaluate(() => new Promise((r) => setTimeout(r, 3000)));
  }
  result[model] = await page.evaluate(() => {
    const fnv = (bytes) => { let h = 2166136261; for (let i = 0; i < bytes.length; i++) { h ^= bytes[i]; h = Math.imul(h, 16777619); } return (h >>> 0).toString(16); };
    const hashArray = (a) => fnv(new Uint8Array(a.buffer, a.byteOffset, a.byteLength));
    const textures = new Map();
    const fingerprintTexture = (texture) => {
      if (textures.has(texture)) return textures.get(texture);
      const image = texture.image;
      const { width, height } = image;
      let pixels;
      if (ArrayBuffer.isView(image.data)) {
        pixels = image.data;
      } else if (image instanceof HTMLCanvasElement || image instanceof OffscreenCanvas) {
        pixels = image.getContext("2d").getImageData(0, 0, width, height).data;
      } else {
        const canvas = new OffscreenCanvas(width, height);
        const ctx = canvas.getContext("2d");
        ctx.drawImage(image, 0, 0);
        pixels = ctx.getImageData(0, 0, width, height).data;
      }
      const { channel, colorSpace, format, internalFormat, type, flipY, premultiplyAlpha, unpackAlignment,
        minFilter, magFilter, wrapS, wrapT, generateMipmaps, anisotropy, matrixAutoUpdate } = texture;
      const value = { size: [width, height], pixels: hashArray(pixels), channel, colorSpace, format, internalFormat,
        type, flipY, premultiplyAlpha, unpackAlignment, minFilter, magFilter, wrapS, wrapT, generateMipmaps,
        anisotropy, matrixAutoUpdate, uvMatrix: texture.matrix.toArray() };
      textures.set(texture, value);
      return value;
    };
    const out = [];
    const { model } = window.__scene;
    model.updateMatrixWorld(true);
    const lid = model.getObjectByName("Console lid");
    // Compose local transforms directly. Inverting and multiplying world matrices
    // feeds animated hinge and model transforms into rounding at the fifth decimal.
    const localMatrix = (object) => {
      const matrix = object.matrix.clone();
      for (let parent = object.parent; parent && parent !== lid && parent !== model; parent = parent.parent) {
        matrix.premultiply(parent.matrix);
      }
      return matrix.elements.map((value) => +value.toFixed(5));
    };
    model.traverse((o) => {
      if (!o.isMesh && !o.isLine && !o.isPoints) return;
      const g = o.geometry;
      const attrs = Object.fromEntries(Object.entries(g.attributes).map(([k, a]) => [k, `${a.itemSize}x${a.count}:${hashArray(a.array)}`]));
      const mats = (Array.isArray(o.material) ? o.material : [o.material]).map((m) => {
        const j = {};
        for (const [k, v] of Object.entries(m)) {
          if (k === "uuid" || k === "id" || k === "version" || k.startsWith("_") || typeof v === "function") continue;
          if (v && v.isColor) j[k] = v.getHexString();
          else if (v && v.isTexture) j[k] = fingerprintTexture(v);
          else if (v && (v.isVector2 || v.isVector3)) j[k] = v.toArray();
          else if (typeof v !== "object" || v === null) j[k] = v;
        }
        return j;
      });
      out.push({ name: o.name, path: o.parent?.name, visible: o.visible, matrix: localMatrix(o), index: g.index ? `${g.index.count}:${hashArray(g.index.array)}` : null, groups: g.groups, drawRange: g.drawRange, attrs, mats, renderOrder: o.renderOrder, castShadow: o.castShadow, receiveShadow: o.receiveShadow });
    });
    return out;
  });
}
console.log(JSON.stringify(result, null, 1));
await browser.close();
