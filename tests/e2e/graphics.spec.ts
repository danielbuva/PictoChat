import { expect, test } from "@playwright/test";

test("Low loads only its small console and reopens offline with the same settings", async ({ page, context }) => {
  test.setTimeout(100_000);
  await page.addInitScript(() => {
    if (!localStorage.getItem("pictochat:graphics")) localStorage.setItem("pictochat:graphics", JSON.stringify({ preset: "low", overrides: {} }));
  });
  const finals: string[] = [];
  context.on("request", (request) => {
    if (/\/console-(lite|phat|dsi|dsixl)-\w+\.meshbin$/.test(request.url())) finals.push(request.url());
  });
  await page.goto("/?s=GRAPHICS");
  await expect(page.locator(".startup-scene.live")).toBeAttached({ timeout: 40_000 });
  await page.getByLabel("Console model").focus();
  await page.getByRole("button", { name: "Graphics", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Graphics" });
  await expect(dialog.getByRole("combobox", { name: "Preset", exact: true })).toHaveValue("low");
  await dialog.getByText("Advanced", { exact: true }).click();
  await dialog.getByRole("combobox", { name: "Shadows", exact: true }).selectOption("contact");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect.poll(async () => page.evaluate(async () => {
    const name = (await caches.keys()).find((key) => key.startsWith("pictochat:offline:"));
    return name ? (await (await caches.open(name)).keys()).map((request) => new URL(request.url).pathname) : [];
  }), { timeout: 20_000 }).toEqual(expect.arrayContaining([expect.stringMatching(/console-preview-lite-\w+\.meshbin$/), expect.stringMatching(/GraphicsSettings-.*\.js$/)]));
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator(".startup-scene.live")).toBeAttached({ timeout: 40_000 });
  await page.getByRole("button", { name: "Graphics", exact: true }).click();
  await dialog.getByText("Advanced", { exact: true }).click();
  await expect(dialog.getByRole("combobox", { name: "Shadows", exact: true })).toHaveValue("contact");
  expect(finals).toEqual([]);
});

test("switching presets keeps the powered console and session", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto("/?s=GRAPHICS");
  await expect(page.locator(".startup-scene.live")).toBeAttached({ timeout: 40_000 });
  await page.getByTestId("power-on").click();
  await page.getByRole("button", { name: "Graphics", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Graphics" });
  await dialog.getByRole("combobox", { name: "Preset", exact: true }).selectOption("low");
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("pictochat:graphics")!).preset)).toBe("low");
  await dialog.getByRole("button", { name: "Close graphics settings" }).click();
  await expect(page.getByTestId("power-on")).toHaveCount(0);
  await expect(page.getByTestId("session-code")).toHaveText("GRAPHICS");
  await expect(page.locator(".startup-scene.live")).toBeAttached();
});
