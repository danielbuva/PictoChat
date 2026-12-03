import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 1100, height: 760 }, colorScheme: "light" });

test("reuses a saved JPEG for the same layout without encoding it again", async ({ page }) => {
  // Two cold WebGL contexts can take tens of seconds in the SwiftShader project.
  test.setTimeout(120_000);
  await page.addInitScript(() => {
    const originalDataUrl = HTMLCanvasElement.prototype.toDataURL;
    HTMLCanvasElement.prototype.toDataURL = function (...args) {
      // Exercise the same fallback even on engines that support WebP encoding.
      if (args[0] === "image/webp" && this.width === 1 && this.height === 1) return originalDataUrl.call(this, "image/png");
      return originalDataUrl.apply(this, args);
    };
    const captureTypes: (string | undefined)[] = [];
    Object.assign(window, { captureTypes });
    const originalToBlob = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (...args) {
      captureTypes.push(args[1]);
      return originalToBlob.apply(this, args);
    };
  });
  const captureTypes = () => page.evaluate(() => (window as Window & { captureTypes?: string[] }).captureTypes);
  let releaseStage: () => void;
  let stage = new Promise<void>((resolve) => { releaseStage = resolve; });
  await page.route("**/assets/Stage-*.js", async (route) => {
    await stage;
    await route.continue();
  });
  const poster = page.locator(".scene-poster");
  await page.goto("/?s=POSTER01", { waitUntil: "domcontentloaded" });
  await expect(poster).toHaveAttribute("src", /\/console-posters\/lite-1100x760(-wk)?\.webp$/);
  releaseStage!();
  await expect(page.locator(".startup-scene.live")).toBeVisible({ timeout: 55_000 });
  await expect(poster).toHaveCount(0);
  await expect.poll(() => page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open("pictochat-console-poster", 1);
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    try {
      return await new Promise<{ type: string; jpeg: boolean } | undefined>((resolve, reject) => {
        const read = db.transaction("poster").objectStore("poster").get("last-dark-frame");
        read.onsuccess = () => {
          const entry = read.result as { bytes: ArrayBuffer; type: string } | undefined;
          if (!entry) return resolve(undefined);
          const [first, second] = new Uint8Array(entry.bytes, 0, 2);
          resolve({ type: entry.type, jpeg: first === 0xff && second === 0xd8 });
        };
        read.onerror = () => reject(read.error);
      });
    } finally {
      db.close();
    }
  })).toEqual({ type: "image/jpeg", jpeg: true });
  expect(await captureTypes()).toEqual(["image/jpeg"]);
  stage = new Promise<void>((resolve) => { releaseStage = resolve; });
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(poster).toHaveAttribute("src", /^blob:/);
  await page.setViewportSize({ width: 1101, height: 760 });
  await expect(poster).toHaveCount(0);
  await page.setViewportSize({ width: 1100, height: 760 });
  await expect(poster).toHaveAttribute("src", /^blob:/);
  releaseStage!();
  await expect(page.locator(".startup-scene.live")).toBeVisible({ timeout: 55_000 });
  expect(await captureTypes()).toEqual([]);
});
