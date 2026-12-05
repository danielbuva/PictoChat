// Renders the app icons from the DualScreen Space mark in docs/brand.
//   dualscreen-space-mark.svg     master mark (64-unit grid) for large icons
//   dualscreen-space-favicon.svg  pixel-aligned 16-unit version for browser tabs
// Usage: node scripts/render-icons.mjs  (needs Playwright Chromium and ImageMagick `magick`)
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";

const root = new URL("..", import.meta.url).pathname;
const brand = join(root, "docs/brand");
const pub = join(root, "client/public");
const charcoal = "#2f2f2f";
const tile = "#e8e6e1";

// Rebuilds a brand SVG with fixed colours (no dark-mode query) at a pixel size.
function flatten(file, { size, background, scale = 1 }) {
  const source = readFileSync(join(brand, file), "utf8");
  const box = Number(source.match(/viewBox="0 0 (\d+)/)[1]);
  const stroke = source.match(/stroke-width:\s*([\d.]+)/)[1];
  const shapes = source.match(/<rect[^>]*\/>/g).join("");
  const half = box / 2;
  const bg = background ? `<rect width="${box}" height="${box}" fill="${background}"/>` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${box} ${box}" width="${size}" height="${size}">${bg}` +
    `<g transform="translate(${half} ${half}) scale(${scale}) translate(-${half} -${half})" ` +
    `fill="none" stroke="${charcoal}" stroke-width="${stroke}">${shapes}</g></svg>`;
}

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
async function render(path, file, options) {
  await page.setViewportSize({ width: options.size, height: options.size });
  await page.setContent(`<style>html,body{margin:0;background:transparent}</style>${flatten(file, options)}`);
  await page.locator("svg").screenshot({ path, omitBackground: !options.background });
}

const work = mkdtempSync(join(tmpdir(), "dualscreen-icons-"));
try {
  // Home-screen and manifest icons: solid tile (iOS fills transparency with black).
  // The pair fills ~70% of the tile height, inside the maskable 80% safe zone.
  const large = { background: tile, scale: 0.75 };
  await render(join(pub, "icons/app-192.png"), "dualscreen-space-mark.svg", { size: 192, ...large });
  await render(join(pub, "icons/app-512.png"), "dualscreen-space-mark.svg", { size: 512, ...large });
  await render(join(pub, "icons/apple-touch-icon.png"), "dualscreen-space-mark.svg", { size: 180, ...large });
  // Two flat colours plus antialiasing fit a small palette; app-192 counts toward the first-view budget.
  for (const name of ["app-192.png", "app-512.png", "apple-touch-icon.png"]) {
    const path = join(pub, "icons", name);
    execFileSync("magick", [path, "-colors", "32", "-strip", "-define", "png:compression-level=9", `PNG8:${path}`]);
  }

  // favicon.ico for browsers without SVG favicons: 16/32 from the pixel grid, 48 from the master.
  const ico = [
    [16, "dualscreen-space-favicon.svg"],
    [32, "dualscreen-space-favicon.svg"],
    [48, "dualscreen-space-mark.svg"],
  ].map(([size, file]) => ({ size, file, path: join(work, `favicon-${size}.png`) }));
  for (const { size, file, path } of ico) await render(path, file, { size });
  execFileSync("magick", [...ico.map(({ path }) => path), join(pub, "favicon.ico")]);

  copyFileSync(join(brand, "dualscreen-space-favicon.svg"), join(pub, "favicon.svg"));
} finally {
  await browser.close();
  rmSync(work, { recursive: true, force: true });
}
