import { expect, test } from "@playwright/test";

const privateValues = ["SECRETROOM", "Private Profile", "Secret game.nds", "secret stack details"];
const description = "The Power button loses focus after closing the settings dialog.";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("pictochat:v1", JSON.stringify({
      state: { view: "flat", profile: { nickname: "Private Profile", message: "secret stack details", configured: true, color: 3 } },
      version: 4,
    }));
    localStorage.setItem("private-game-test", "Secret game.nds");
  });
});

test("feedback is lazy, private by default and gated when the relay is unavailable", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  await page.goto("/?s=SECRETROOM");
  const trigger = page.getByRole("button", { name: "Feedback", exact: true });
  await expect(trigger).toBeVisible();
  expect(requests.some((url) => /FeedbackPanel-|\/api\/feedback/.test(url))).toBe(false);
  const pending = page.waitForResponse((response) => response.url().endsWith("/api/feedback/prepare"));
  await trigger.click();
  const prepared = await pending;
  expect(prepared.status()).toBe(503);
  expect(await prepared.json()).toEqual({ available: false });
  const dialog = page.getByRole("dialog", { name: "Feedback" });
  await expect(dialog.getByText("Feedback is unavailable here.")).toBeVisible();
  await expect(dialog.getByText(/published on the public GitHub/)).toBeVisible();
  await expect(dialog.getByLabel("Include diagnostics")).not.toBeChecked();
  await expect(dialog.getByRole("button", { name: "Send feedback" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test("the empty Feedback description boundary is visible across themes", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.route("**/api/feedback/prepare", (route) => route.fulfill({ json: { available: true, challenge: "fixture-challenge" } }));
  await page.goto("/?s=SECRETROOM");
  const trigger = page.getByRole("button", { name: "Feedback", exact: true });
  const dialog = page.getByRole("dialog", { name: "Feedback" });
  const field = dialog.getByRole("textbox", { name: "Description" });
  const samples = [];

  for (const theme of ["light", "dark", "oled"]) {
    await page.getByTestId(`appearance-${theme}`).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await trigger.press("Enter");
    await field.scrollIntoViewIfNeeded();
    await expect(field).toBeInViewport({ ratio: 1 });
    await expect(field).toBeEnabled();
    await expect(field).toHaveValue("");
    await expect(field).not.toBeFocused();

    const sample = await field.evaluate((textarea) => {
      const style = getComputedStyle(textarea);
      const dialogColor = getComputedStyle(textarea.closest("dialog")!).backgroundColor;
      const formColor = getComputedStyle(textarea.parentElement!).backgroundColor;
      const swatch = document.createElement("canvas");
      swatch.width = swatch.height = 1;
      const context = swatch.getContext("2d")!;
      const paint = (color: string) => { context.fillStyle = color; context.fillRect(0, 0, 1, 1); };
      const luminance = () => Array.from(context.getImageData(0, 0, 1, 1).data.slice(0, 3))
        .map((value) => value / 255)
        .map((channel) => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4)
        .reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0);
      paint(dialogColor);
      paint(formColor);
      const backdrop = luminance();
      // A translucent border is painted over the field fill when it extends to the border box.
      if (style.backgroundClip === "border-box") paint(style.backgroundColor);
      paint(style.borderTopColor);
      const border = luminance();
      return {
        borderColor: style.borderTopColor, borderWidth: parseFloat(style.borderTopWidth), dialogColor,
        ratio: (Math.max(backdrop, border) + 0.05) / (Math.min(backdrop, border) + 0.05),
      };
    });
    expect(sample.borderWidth).toBeGreaterThan(0);
    expect.soft(sample.ratio, `${theme} description boundary contrast`).toBeGreaterThanOrEqual(3);
    samples.push({ theme, ...sample });
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  }
  await testInfo.attach("feedback-description-boundary-contrast", { body: JSON.stringify(samples), contentType: "application/json" });
});

for (const colorScheme of ["light", "dark"] as const) {
  test(`short Feedback keeps the focused Category below its header in ${colorScheme}`, async ({ page, browserName }) => {
    await page.setViewportSize({ width: 320, height: 256 });
    await page.emulateMedia({ colorScheme, reducedMotion: "no-preference" });
    await page.route("**/api/feedback/prepare", (route) => route.fulfill({ json: { available: true, challenge: "fixture-challenge" } }));
    await page.goto("/?s=SECRETROOM");
    await expect(page.locator("html")).toHaveAttribute("data-theme", colorScheme);

    const trigger = page.getByRole("button", { name: "Feedback", exact: true });
    await trigger.press("Enter");
    const dialog = page.getByRole("dialog", { name: "Feedback" });
    const close = dialog.getByRole("button", { name: "Close", exact: true });
    await dialog.getByRole("checkbox", { name: "Include diagnostics" }).press("Space");
    await expect(dialog.getByTestId("feedback-preview")).toBeVisible();

    const previous = browserName === "webkit" && process.platform === "darwin" ? "Alt+Shift+Tab" : "Shift+Tab";
    await page.keyboard.press(previous);
    await expect(dialog.getByRole("textbox", { name: "Description" })).toBeFocused();
    await page.keyboard.press(previous);
    const category = dialog.getByRole("combobox", { name: "Category" });
    await expect(category).toBeFocused();
    await expect.poll(() => category.evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      const header = element.closest("dialog")!.querySelector("header")!.getBoundingClientRect();
      const center = document.elementFromPoint(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
      return bounds.top >= header.bottom && center === element;
    })).toBe(true);

    await expect(close).toBeInViewport({ ratio: 1 });
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });
}

for (const includeDiagnostics of [false, true]) {
  test(`posts ${includeDiagnostics ? "only the approved diagnostic preview" : "no diagnostic data"}`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 640 });
    let body: unknown;
    await page.route("**/api/feedback/prepare", (route) => route.fulfill({ json: { available: true, challenge: "fixture-challenge" } }));
    await page.route("**/api/feedback", (route) => {
      expect(route.request().headers().referer).toBeUndefined();
      body = route.request().postDataJSON();
      return route.fulfill({ json: { status: "submitted" } });
    });
    await page.goto("/?s=SECRETROOM");
    await page.getByRole("button", { name: "Feedback", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Feedback" });
    await expect(dialog).toBeVisible();
    await dialog.getByLabel("Description").fill(description);
    await expect(dialog.getByRole("button", { name: "Send feedback" })).toBeDisabled();
    let approved;
    if (includeDiagnostics) {
      await dialog.getByLabel("Include diagnostics").check();
      approved = JSON.parse(await dialog.getByTestId("feedback-preview").innerText());
      expect(approved).toMatchObject({ browser: expect.any(String), view: "flat", model: "lite" });
    }
    await dialog.getByLabel("I understand this report will be public.").check();
    await dialog.getByRole("button", { name: "Send feedback" }).click();
    await expect(dialog.getByText("Your report was sent to GitHub.")).toBeVisible();
    expect(body).toEqual({
      challenge: "fixture-challenge", website: "",
      report: { category: "bug", description, acknowledgePublic: true, ...(includeDiagnostics ? { diagnostics: approved } : {}) },
    });
    for (const value of privateValues) expect(JSON.stringify(body)).not.toContain(value);
  });
}
