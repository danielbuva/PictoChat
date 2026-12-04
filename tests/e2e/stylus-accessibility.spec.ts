import { expect, test } from "@playwright/test";

test("the DS Lite stylus can be removed and returned from the keyboard", async ({ browserName, page }) => {
  test.setTimeout(60_000);
  await page.addInitScript(() => {
    localStorage.setItem("pictochat:graphics", JSON.stringify({ preset: "low", overrides: {} }));
  });
  await page.goto("/");
  await expect(page.locator(".startup-scene.live")).toBeAttached({ timeout: 35_000 });
  const accessories = page.getByRole("button", { name: "Accessories", exact: true });
  await accessories.focus();
  await page.keyboard.press("Enter");
  const panel = page.getByRole("region", { name: "Console accessories" });
  const remove = panel.getByRole("button", { name: "Remove stylus", exact: true });
  const replace = panel.getByRole("button", { name: "Return stylus", exact: true });
  await expect(remove).toBeEnabled();

  // A production build with VITE_SCENE_HOOK=1 can verify the animated model pose.
  const inspectScene = await page.evaluate(() => !!(window as any).__scene);
  if (process.env.VITE_SCENE_HOOK === "1") expect(inspectScene).toBe(true);
  const travel = () => page.evaluate(() => {
    let position = -1;
    (window as any).__scene.model.traverseVisible((part: {
      userData: { control?: string };
      parent?: { position: { x: number } };
    }) => {
      if (part.userData.control === "stylus" && part.parent) position = part.parent.position.x;
    });
    return position;
  });
  if (inspectScene) await expect.poll(travel).toBe(0);

  await page.keyboard.press("Tab");
  // Safari also supports Option-Tab when regular Tab skips buttons.
  if (browserName === "webkit" && !await remove.evaluate((button) => button === document.activeElement)) {
    await accessories.press("Alt+Tab");
  }
  await expect(remove).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(replace).toBeFocused();
  if (inspectScene) await expect.poll(travel, { timeout: 10_000 }).toBeGreaterThan(5.19);

  await page.keyboard.press("Space");
  await expect(remove).toBeFocused();
  if (inspectScene) await expect.poll(travel, { timeout: 10_000 }).toBeCloseTo(0, 2);

  await page.getByLabel("Console model").selectOption("phat");
  await expect(remove).toBeHidden({ timeout: 15_000 });
});
