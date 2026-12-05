// Regenerate the public WebP assets from a production build made with VITE_SCENE_HOOK=1.
// node scripts/console-posters.mjs http://127.0.0.1:8798/ [--gpu] [--missing]
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { tsImport } from "tsx/esm/api";
import { chromium, webkit } from "@playwright/test";

const base = process.argv[2];
if (!base) throw new Error("Pass the URL of an instrumented production build");
const gpu = process.argv.includes("--gpu");
const webpQuality = 0.83;
const sizes = [[1100, 760, 1], [1440, 900, 1], [390, 635, 2], [860, 600, 1], [1280, 720, 1]];
const { computePlayPose } = await tsImport("../client/src/hardware/playPose.ts", import.meta.url);
const { DS_DIMENSIONS, DSI_DIMENSIONS, DSI_XL_DIMENSIONS } = await tsImport("../client/src/hardware/models/dimensions.ts", import.meta.url);
const dimensions = { phat: DS_DIMENSIONS, dsi: DSI_DIMENSIONS, dsixl: DSI_XL_DIMENSIONS };
const manifestPath = new URL("../client/src/hardware/consolePosters.json", import.meta.url);
const previous = process.argv.includes("--missing") ? JSON.parse(await readFile(manifestPath, "utf8")) : [];

function minCropWidth({ width, height, insets, model }) {
  const pose = computePlayPose(width, height, insets, dimensions[model]);
  let min = width;
  // A narrower viewport can use a centre crop while the exact same model bounds and
  // HUD still produce the same camera. Stop before the first horizontal or portrait fit change.
  while (min > 1) {
    const next = computePlayPose(min - 1, height, insets, dimensions[model]);
    if (pose.position.distanceToSquared(next.position) > 1e-16 || pose.target.distanceToSquared(next.target) > 1e-16) break;
    min--;
  }
  return min;
}
const models = { lite: "polar-white", phat: "platinum-silver", dsi: "matte-black", dsixl: "burgundy" };
const output = new URL("../client/public/console-posters/", import.meta.url);
const manifest = [];
await mkdir(fileURLToPath(output), { recursive: true });
const chrome = await chromium.launch({ args: gpu
  ? ["--enable-gpu", ...(process.platform === "darwin" ? ["--use-gl=angle", "--use-angle=metal"] : [])]
  : ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const safari = await webkit.launch();
try {
  const encoder = await chrome.newPage();
  for (const [native, browser] of [[true, chrome], [false, safari]]) {
    for (const [model, shell] of Object.entries(models)) for (const [width, height, deviceScaleFactor] of sizes) {
      const file = `${model}-${width}x${height}${native ? "" : "-wk"}.webp`;
      const existing = previous.find(layout => layout.width === width && layout.height === height &&
        layout.suffix === (native ? "" : "-wk") && layout.minWidth[model] !== undefined);
      if (existing) {
        const poster = { model, file, width, height, insets: existing.insets };
        manifest.push({ ...poster, minWidth: minCropWidth(poster) });
        continue;
      }
      const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor, colorScheme: "light" });
      try {
        const { insets, type, bytes } = await capture(page, model, shell);
        if (manifest.some((poster) => poster.model === model && poster.width === width && poster.height === height &&
          poster.insets.top === insets.top && poster.insets.bottom === insets.bottom && poster.insets.side === insets.side)) continue;
        const webp = type === "image/webp" ? bytes : await encoder.evaluate(async ({ input, quality }) => {
          const image = await createImageBitmap(new Blob([Uint8Array.from(input)]));
          const canvas = new OffscreenCanvas(image.width, image.height);
          canvas.getContext("2d").drawImage(image, 0, 0);
          const blob = await canvas.convertToBlob({ type: "image/webp", quality });
          if (blob.type !== "image/webp") throw new Error("WebP encoding unavailable");
          return [...new Uint8Array(await blob.arrayBuffer())];
        }, { input: bytes, quality: webpQuality });
        if (webp.length >= 40 * 1024) throw new Error(`${file} is ${webp.length} bytes`);
        await writeFile(new URL(file, output), Uint8Array.from(webp));
        const poster = { model, file, width, height, insets };
        manifest.push({ ...poster, minWidth: minCropWidth(poster) });
        console.log(`${file} ${webp.length} bytes`);
      } finally {
        await page.close();
      }
    }
  }
  const layouts = new Map();
  for (const { model, file, width, height, insets, minWidth } of manifest) {
    const suffix = file.endsWith("-wk.webp") ? "-wk" : "";
    const key = JSON.stringify([width, height, insets, suffix]);
    if (!layouts.has(key)) layouts.set(key, { width, height, suffix, insets, minWidth: {} });
    layouts.get(key).minWidth[model] = minWidth;
  }
  await writeFile(manifestPath, JSON.stringify([...layouts.values()], null, 2) + "\n");
} finally {
  await Promise.all([chrome.close(), safari.close()]);
}

async function capture(page, model, shell) {
  await page.addInitScript(({ model, shell, quality }) => {
    localStorage.setItem("dualscreen:v1", JSON.stringify({ state: { hardware: { model, shell } }, version: 4 }));
    let scene;
    const seen = new WeakSet();
    Object.defineProperty(window, "__scene", {
      get: () => scene,
      set(value) {
        scene = value;
        if (seen.has(value.gl)) return;
        seen.add(value.gl);
        const render = value.gl.render;
        value.gl.render = function (root, ...args) {
          render.call(this, root, ...args);
          if (root !== scene.scene || scene.quality === "preview" || !scene.model?.getObjectByName("Console lid") || window.posterCapture) return;
          if (window.__dualscreen.system.power !== "off") throw new Error("The console must be powered off");
          const insets = scene.posterInsets;
          if (!insets) throw new Error("The build is missing the poster layout hook");
          window.posterCapture = new Promise((resolve, reject) => {
            this.domElement.toBlob(async (blob) => {
              if (!blob) return reject(new Error("Canvas encoding unavailable"));
              resolve({ insets, type: blob.type, bytes: [...new Uint8Array(await blob.arrayBuffer())] });
            }, "image/webp", quality);
          });
        };
      },
    });
  }, { model, shell, quality: webpQuality });
  await page.goto(new URL("?s=POSTER01", base).href);
  await page.waitForFunction(() => window.posterCapture, null, { timeout: 120_000 });
  return page.evaluate(() => window.posterCapture);
}
