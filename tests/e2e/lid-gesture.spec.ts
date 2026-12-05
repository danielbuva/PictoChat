import { expect, test, type Page } from "@playwright/test";
import { useLowGraphics } from "./helpers";

async function screenPoints(page: Page) {
  return page.evaluate(() => {
    const { top, bottom } = (window as any).__dualscreen.projectScreens();
    const [a, b, c, d] = top;
    const edge = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const rise = { x: edge.x - (c.x + d.x) / 2, y: edge.y - (c.y + d.y) / 2 };
    return {
      grip: { x: edge.x + 0.09 * rise.x, y: edge.y + 0.09 * rise.y },
      lcd: { x: edge.x - rise.x / 2, y: edge.y - rise.y / 2 },
      base: { x: bottom[0].x, y: bottom[0].y },
    };
  });
}

test("only the bezel above the LCD grips the lid, and the drag follows the viewing direction", async ({ page }) => {
  test.setTimeout(75_000);
  await useLowGraphics(page);
  await page.setViewportSize({ width: 1000, height: 700 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/?s=LIDCHECK");
  await expect(page.locator(".startup-scene.live .stage canvas")).toBeVisible({ timeout: 40_000 });
  await page.waitForFunction(() => (window as any).__dualscreen?.projectScreens?.());

  const lock = page.getByRole("button", { name: "Lock camera", exact: true });
  await lock.click();
  const initial = await screenPoints(page);
  await page.mouse.move(initial.lcd.x, initial.lcd.y);
  await page.mouse.down();
  await page.mouse.move(initial.lcd.x, initial.lcd.y + 120, { steps: 8 });
  expect((await screenPoints(page)).lcd.y).toBeCloseTo(initial.lcd.y, 0);
  await page.mouse.up();

  await page.mouse.move(initial.grip.x, initial.grip.y);
  await page.mouse.down();
  await page.mouse.move(initial.grip.x, initial.grip.y + 120, { steps: 8 });
  await expect.poll(async () => (await screenPoints(page)).grip.y).toBeGreaterThan(initial.grip.y + 8);
  await page.mouse.move(initial.grip.x, initial.grip.y, { steps: 8 });
  await expect.poll(async () => (await screenPoints(page)).lcd.y).toBeCloseTo(initial.lcd.y, 0);
  await page.mouse.up();

  await lock.click();
  for (const side of [-1, 1]) {
    if (side === 1) {
      await page.getByRole("button", { name: "Focus", exact: true }).click();
      await expect.poll(async () => (await screenPoints(page)).lcd.x).toBeCloseTo(initial.lcd.x, 0);
    }
    await page.mouse.move(500, 640);
    // Move back before orbiting so the visible bezel clears the page toolbar.
    const beforeZoom = (await screenPoints(page)).lcd.y;
    await page.mouse.wheel(0, 140);
    await expect.poll(async () => Math.abs((await screenPoints(page)).lcd.y - beforeZoom)).toBeGreaterThan(4);
    await page.mouse.down({ button: "middle" });
    await page.mouse.move(500 - side * 114, 640, { steps: 8 });
    await page.mouse.up({ button: "middle" });
    await expect.poll(async () => Math.abs((await screenPoints(page)).lcd.x - initial.lcd.x)).toBeGreaterThan(50);
    // Wait for orbit damping to settle before starting the next gesture.
    await expect.poll(async () => {
      const current = await screenPoints(page);
      await page.waitForTimeout(80);
      return Math.abs((await screenPoints(page)).base.x - current.base.x);
    }).toBeLessThan(0.2);
    // Hold the profile fixed so projected motion comes only from the lid.
    await lock.click();
    const fromSide = await screenPoints(page);
    expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.matches(".stage canvas"), fromSide.grip)).toBe(true);
    await page.mouse.move(fromSide.grip.x, fromSide.grip.y);
    await page.mouse.down();
    await page.mouse.move(fromSide.grip.x - side * 95, fromSide.grip.y, { steps: 8 });
    await expect.poll(async () => side * (fromSide.lcd.x - (await screenPoints(page)).lcd.x)).toBeGreaterThan(10);
    const closed = (await screenPoints(page)).lcd.x;
    await page.mouse.move(fromSide.grip.x + side * 25, fromSide.grip.y, { steps: 8 });
    await expect.poll(async () => side * ((await screenPoints(page)).lcd.x - closed)).toBeGreaterThan(10);
    await page.mouse.up();
    await lock.click();
  }
});
