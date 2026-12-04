import { expect, test } from "@playwright/test";
import type { TouchEvent } from "../../client/src/os/types";
import type { System } from "../../client/src/os/System";
import { useLowGraphics } from "./helpers";

test("3D environments load on demand, retain book framing and remember lighting", async ({ page }) => {
  test.setTimeout(100_000);
  await useLowGraphics(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const modules: string[] = [];
  page.on("request", request => {
    const name = new URL(request.url()).pathname.match(/\/(EnvironmentControls|Interior|Desk|Bedroom)-[^/]+\.js$/)?.[1];
    if (name) modules.push(name);
  });
  const dialog = page.getByRole("dialog", { name: "Graphics" });
  const open = async () => {
    await page.getByLabel("Console model").focus();
    await page.getByRole("button", { name: "Graphics", exact: true }).click();
  };
  const expand = () => dialog.getByText("Environments", { exact: true }).click();
  const scene = dialog.getByRole("combobox", { name: "Scene", exact: true });
  const lighting = dialog.getByRole("combobox", { name: "Lighting", exact: true });
  await page.goto("/?s=ROOMS");
  await expect(page.locator(".startup-scene.live")).toBeAttached({ timeout: 45_000 });
  await page.getByTestId("orientation-book-right").click();
  const screens = () => page.evaluate(() => {
    const corners = (window as any).__dualscreen.projectScreens?.();
    if (!corners || corners.top[0].x >= corners.bottom[0].x) return null;
    return [...corners.top, ...corners.bottom].map((p: { x: number; y: number }) => [Math.round(p.x), Math.round(p.y)]);
  });
  await expect.poll(screens).not.toBeNull();
  const book = await screens();
  await open();
  await expect(dialog).toBeVisible();
  expect(modules).toEqual([]);
  await expand();
  await expect(scene).toHaveValue("minimal");
  expect(modules).toEqual(["EnvironmentControls"]);
  await scene.selectOption("desk");
  await expect.poll(() => modules.includes("Desk") && modules.includes("Interior")).toBe(true);
  expect(modules).not.toContain("Bedroom");
  await lighting.selectOption("sunset");
  await dialog.getByRole("button", { name: "Close graphics settings" }).click();
  await expect.poll(screens).toEqual(book);

  await open(); await expand();
  await scene.selectOption("bedroom");
  await lighting.selectOption("night");
  await expect.poll(() => modules).toContain("Bedroom");
  await dialog.getByRole("button", { name: "Close graphics settings" }).click();
  await expect.poll(screens).toEqual(book);

  // Dispatch through the browser and the 3D LCD hit surface while both the quilt and props are mounted.
  await page.getByTestId("power-on").click();
  const touchPoint = await page.evaluate(() => {
    const debug = (window as any).__dualscreen;
    const system: System = debug.system;
    const touch = system.touch.bind(system);
    system.touch = (e: TouchEvent) => {
      if (e.phase === "down") debug.environmentTap = { x: e.x, y: e.y };
      touch(e);
    };
    return debug.projectScreens({ x: 99.5, y: 51.5 }).touchPoint;
  });
  await page.mouse.click(touchPoint.x, touchPoint.y);
  const tap = await page.evaluate(() => (window as any).__dualscreen.environmentTap);
  expect(Math.abs(tap.x - 99.5)).toBeLessThan(2);
  expect(Math.abs(tap.y - 51.5)).toBeLessThan(2);

  modules.length = 0;
  await page.reload();
  await expect(page.locator(".startup-scene.live")).toBeAttached({ timeout: 45_000 });
  await expect.poll(() => modules).toContain("Bedroom");
  expect(modules).not.toContain("Desk");
  expect(modules).not.toContain("EnvironmentControls");
  await open(); await expand();
  await expect(scene).toHaveValue("bedroom");
  await expect(lighting).toHaveValue("night");
  await scene.selectOption("minimal");
  await expect(lighting).toHaveCount(0);
});
