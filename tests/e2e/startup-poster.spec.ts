import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 1100, height: 760 }, colorScheme: "light" });

test("shows a stock poster, then reuses the dark frame only for the same layout", async ({ page }) => {
  // Two cold WebGL contexts can take tens of seconds in the SwiftShader project.
  test.setTimeout(120_000);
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
      return await new Promise<string | undefined>((resolve, reject) => {
        const read = db.transaction("poster").objectStore("poster").get("last-dark-frame");
        read.onsuccess = () => {
          const bytes: ArrayBuffer | undefined = read.result?.bytes;
          resolve(bytes && String.fromCharCode(...new Uint8Array(bytes, 8, 4)));
        };
        read.onerror = () => reject(read.error);
      });
    } finally {
      db.close();
    }
  })).toBe("WEBP");
  stage = new Promise<void>((resolve) => { releaseStage = resolve; });
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(poster).toHaveAttribute("src", /^blob:/);
  await page.setViewportSize({ width: 1101, height: 760 });
  await expect(poster).toHaveCount(0);
  releaseStage!();
  await expect(page.locator(".startup-scene.live")).toBeVisible({ timeout: 55_000 });
});
