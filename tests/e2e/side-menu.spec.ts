import { devices, expect, test } from "@playwright/test";
import { useLowGraphics } from "./helpers";

test("phone view keeps the camera and lid controls outside a collapsed vertical menu", async ({ browser, browserName, baseURL }) => {
  const context = await browser.newContext({
    ...(browserName === "webkit" ? devices["iPhone 15"] : devices["Pixel 7"]),
    baseURL,
  });
  try {
    const page = await context.newPage();
    await useLowGraphics(page);
    await page.goto("/?s=MENUTEST");
    const toggle = page.getByRole("button", { name: "Menu", exact: true });
    const drawer = page.locator("#side-menu");
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(drawer).toBeHidden();
    for (const name of ["Focus", "Lock camera", "Close lid"]) {
      await expect(page.getByRole("button", { name, exact: true })).toBeVisible();
    }
    await expect(page.getByRole("radiogroup", { name: "Console orientation" })).toBeVisible();
    await expect(page.getByRole("combobox", { name: "Console model" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Invite a friend" })).toHaveCount(0);
    await toggle.tap();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    const entries = drawer.locator(":scope > button, :scope > select");
    const boxes = await entries.evaluateAll(elements => elements.map(element => {
      const { top, bottom } = element.getBoundingClientRect();
      return { top, bottom };
    }));
    expect(boxes.length).toBeGreaterThan(5);
    expect(boxes.every((box, index) => index === 0 || boxes[index - 1].bottom <= box.top)).toBe(true);
    await drawer.getByRole("button", { name: "Scrapbook", exact: true }).tap();
    const scrapbook = page.getByRole("dialog", { name: "Scrapbook", exact: true });
    await expect(scrapbook).toBeVisible();
    await scrapbook.getByRole("button", { name: "Close", exact: true }).tap();
    await drawer.getByRole("button", { name: "Scrapbook", exact: true }).press("Escape");
    await expect(toggle).toBeFocused();
    await expect(drawer).toBeHidden();

    const size = page.viewportSize()!;
    await page.setViewportSize({ width: size.height, height: size.width });
    await expect(toggle).toBeInViewport();
    await toggle.tap();
    await expect(drawer.getByRole("button", { name: "Invite a friend" })).toBeVisible();
    await toggle.tap();
    await expect(drawer).toBeHidden();
  } finally {
    await context.close();
  }
});

test("a direct room invitation can open before the menu is expanded", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("dualscreen:v1", JSON.stringify({ state: { view: "flat" }, version: 4 })));
  await page.goto("/?s=MENUTEST&r=C");
  const invitation = page.getByRole("dialog", { name: "PictureChat invitation" });
  await expect(invitation).toBeVisible();
  await expect(page.locator("#side-menu")).toBeHidden();
  await invitation.getByRole("button", { name: "Cancel" }).click();
  const toggle = page.getByRole("button", { name: "Menu", exact: true });
  await expect(toggle).toBeFocused();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
});
