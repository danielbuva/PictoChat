// Usage: node scripts/shot.mjs <url> <out.png> [w] [h] [jsBeforeShot]
import { chromium } from "@playwright/test";
const [url, out, w = "1280", h = "800", js] = process.argv.slice(2);
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: +w, height: +h }, deviceScaleFactor: 1 });
page.on("console", (m) => m.type() === "error" && console.error("console:", m.text()));
page.on("pageerror", (e) => console.error("pageerror:", e.message));
await page.goto(url);
await page.waitForTimeout(1500);
if (js) await page.evaluate(js);
await page.waitForTimeout(1200);
await page.screenshot({ path: out });
await browser.close();
