import { expect, test } from "@playwright/test";
import { openConsoleMenu } from "./helpers";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("dualscreen:v1", JSON.stringify({
    version: 5, state: { view: "flat" },
  })));
  await page.goto("/?s=MOTION23");
});

test("a drawer reverses from its current fold and leaves closed controls inert", async ({ page }) => {
  await openConsoleMenu(page);
  const drawer = page.locator(".menu-motion");
  await expect(drawer).toHaveCSS("transform", "none");
  const frame = await drawer.evaluate(async (element) => {
    const trigger = document.querySelector<HTMLButtonElement>(".menu-toggle")!;
    document.documentElement.style.setProperty("--motion-travel-quick", "500ms");
    trigger.click();
    await new Promise(requestAnimationFrame);
    getComputedStyle(element).transform;
    const fold = element.getAnimations().find((animation) => (animation as CSSTransition).transitionProperty === "transform")!;
    fold.pause();
    fold.currentTime = 250;
    const before = new DOMMatrix(getComputedStyle(element).transform).d;
    const inert = element.inert;
    trigger.click();
    await Promise.resolve();
    const after = new DOMMatrix(getComputedStyle(element).transform).d;
    return { before, after, inert };
  });
  expect(frame.inert).toBe(true);
  expect(frame.before).toBeGreaterThan(0.9);
  expect(frame.before).toBeLessThan(1);
  expect(frame.after).toBeCloseTo(frame.before, 2);
  await expect(drawer).toHaveAttribute("data-state", "open");
  await expect(drawer).toHaveCSS("transform", "none");
});

test("model navigation snaps between pages and reduced motion keeps travel instant", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openConsoleMenu(page);
  const rail = page.getByRole("group", { name: "Console model" });
  await expect(rail).toHaveCSS("scroll-snap-type", "x mandatory");
  await page.getByRole("button", { name: "Next console model" }).press("Enter");
  await expect(rail.getByRole("button", { name: "DualScreen Camera", exact: true })).toHaveAttribute("aria-pressed", "true");
  expect(await rail.evaluate(el => el.scrollLeft > 0)).toBe(true);
  await expect(page.locator(".menu-motion")).toHaveCSS("transform", "none");
  await expect(rail.getByRole("button", { name: "DualScreen Camera", exact: true })).toHaveCSS("scale", "none");
});

test("modal exit stays in the top layer while immediately releasing focus", async ({ page }) => {
  await openConsoleMenu(page);
  const trigger = page.getByRole("button", { name: "Invite a friend" });
  await trigger.press("Enter");
  const dialog = page.locator("dialog.invite-panel");
  await expect(dialog).toBeVisible();
  await expect.poll(() => dialog.evaluate(el => getComputedStyle(el).getPropertyValue("--modal-rise"))).toBe("10px");
  const exit = await dialog.evaluate((element: HTMLDialogElement) => {
    element.querySelector<HTMLButtonElement>("header button")!.click();
    const state = element.dataset.state;
    const passThrough = !element.matches(":modal") && element.matches(":popover-open") && element.inert;
    (document.activeElement as HTMLButtonElement).click();
    return { state, passThrough, reopened: element.matches(":modal") && !element.inert };
  });
  expect(exit).toEqual({ state: "closing", passThrough: true, reopened: true });
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
});
