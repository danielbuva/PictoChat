import { expect, test } from "@playwright/test";

test("the index preloads the saved 3D model and skips flat view", async ({ page }) => {
  await page.addInitScript(() => {
    const view = new URLSearchParams(location.search).get("view");
    localStorage.setItem("pictochat:v1", JSON.stringify({ state: { view, hardware: { model: "dsi", shell: "matte-black" } }, version: 4 }));
  });
  let release!: () => void;
  const entry = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/assets/index-*.js", async (route) => {
    await entry;
    await route.continue();
  });
  const geometry = page.waitForRequest((request) => /\/console-dsi-[a-f0-9]+\.meshbin$/.test(request.url()));
  const early = page.locator("link[data-console-chunk]");
  try {
    await page.goto("/?view=3d", { waitUntil: "commit" });
    await expect(early.and(page.locator('link[rel="modulepreload"][href*="/Stage-"]'))).toHaveCount(1);
    await expect(early.and(page.locator('link[rel="modulepreload"][href*="/DSi-"]'))).toHaveCount(1);
    expect(await geometry).toBeTruthy();
  } finally {
    release();
  }
  await page.goto("/?view=flat", { waitUntil: "domcontentloaded" });
  await expect(early).toHaveCount(0);
});
