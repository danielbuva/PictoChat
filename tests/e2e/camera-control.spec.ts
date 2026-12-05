import { expect, test, type Page } from "@playwright/test";
import { useLowGraphics } from "./helpers";

const corner = (page: Page): Promise<{ x: number; y: number }> => page.evaluate(() =>
  (window as any).__dualscreen.projectScreens().bottom[0]);

test("the camera orbits by default, locks in place and focuses independently", async ({ page }) => {
  test.setTimeout(75_000);
  await useLowGraphics(page);
  await page.setViewportSize({ width: 1000, height: 700 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?s=CAMERACHECK");
  await expect(page.locator(".startup-scene.live .stage canvas")).toBeVisible({ timeout: 45_000 });
  const lock = page.getByRole("button", { name: "Lock camera", exact: true });
  const focus = page.getByRole("button", { name: "Focus", exact: true });
  await expect(lock).toHaveAttribute("aria-pressed", "false");
  const original = await corner(page);
  const distanceFrom = async (anchor: typeof original) => {
    const next = await corner(page);
    return Math.hypot(next.x - anchor.x, next.y - anchor.y);
  };
  const orbit = async () => {
    await page.mouse.move(104, 505);
    await page.mouse.down();
    await page.mouse.move(225, 460, { steps: 8 });
    await page.mouse.up();
  };
  await orbit();
  await expect.poll(() => distanceFrom(original)).toBeGreaterThan(25);

  await lock.click();
  await expect(lock).toHaveAttribute("aria-pressed", "true");
  const locked = await corner(page);
  await orbit();
  await page.mouse.wheel(0, -300);
  await expect.poll(() => distanceFrom(locked)).toBeLessThan(0.2);
  await focus.click();
  await expect.poll(() => distanceFrom(original)).toBeLessThan(1);
  await expect(lock).toHaveAttribute("aria-pressed", "true");

  await lock.click();
  await orbit();
  await expect.poll(() => distanceFrom(original)).toBeGreaterThan(25);
  await focus.click();
  await expect.poll(() => distanceFrom(original)).toBeLessThan(1);
  await expect(lock).toHaveAttribute("aria-pressed", "false");
  await orbit();
  await expect.poll(() => distanceFrom(original)).toBeGreaterThan(25);
});
