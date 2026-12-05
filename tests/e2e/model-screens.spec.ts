import { expect, test, type Page } from "@playwright/test";
import type { ConsoleModel } from "../../client/src/store/profile";
import type { System } from "../../client/src/os/System";
import { FAVORITE_COLORS } from "@dualscreen/shared";
import { openConsoleMenu, useLowGraphics } from "./helpers";

// The held response must reach Playwright's route even on repeat requests.
test.use({ serviceWorkers: "block" });

async function openConsole(page: Page, model: ConsoleModel) {
  await useLowGraphics(page);
  await page.addInitScript((selected) => {
    localStorage.setItem("dualscreen:v1", JSON.stringify({ state: {
      profile: { nickname: "Tester", color: 4, message: "", birthMonth: 1, birthDay: 1, configured: true },
      hardware: { model: selected, shell: selected === "dsi" ? "matte-black" : "polar-white" },
    }, version: 4 }));
  }, model);
  await page.goto("/?s=SCREENS");
  await expect(page.locator(".startup-scene.live .stage canvas")).toBeVisible({ timeout: 60_000 });
  await expect.poll(() => readScreen(page), { timeout: 30_000 }).toMatchObject({ model });
}

async function readScreen(page: Page) {
  return page.evaluate(() => {
    const { system }: { system: System } = (window as any).__dualscreen;
    const app = system.activeApp as (System["activeApp"] & { menuStyle?: string });
    const ctx = system.screens.top.ctx;
    return {
      model: system.displayedModel,
      route: system.activeAppId,
      style: app?.menuStyle,
      selection: app?.menuSelection?.(),
      bar: Array.from(ctx.getImageData(1, 1, 1, 1).data),
      border: Array.from(ctx.getImageData(1, 19, 1, 1).data),
      transitioning: system.transitioning,
    };
  });
}

function colorPixel(hex: string) {
  return [...[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)), 255];
}

test("the visible console and its home menu switch together in both directions", async ({ page }) => {
  test.setTimeout(180_000);
  let blocked = false;
  let release!: () => void;
  const hold = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/assets/console-preview-lite-*.meshbin", async (route) => {
    blocked = true;
    await hold;
    await route.continue();
  });
  await openConsole(page, "dsi");
  await page.evaluate(() => {
    const debug = (window as any).__dualscreen;
    debug.system.powerOn("menu");
    debug.modelScreenSounds = [];
    debug.system.onSound((sound: string) => debug.modelScreenSounds.push(sound));
  });
  const read = () => readScreen(page);
  const dsi = { model: "dsi", style: "dsi", border: [169, 181, 192, 255], transitioning: false };
  await expect.poll(read, { timeout: 30_000 }).toMatchObject(dsi);
  // Finish the firmware entrance before navigating, independent of draw cadence.
  await page.evaluate(() => (window as any).__dualscreen.system.frame(0.3, performance.now()));
  await page.keyboard.press("ArrowRight");
  await expect.poll(read, { timeout: 30_000 }).toMatchObject({ ...dsi, selection: "settings" });
  await openConsoleMenu(page);
  const model = page.getByLabel("Console model");
  try {
    await model.selectOption("lite");
    await expect.poll(() => blocked).toBe(true);
    expect(await read()).toMatchObject({ ...dsi, selection: "settings" });
  } finally {
    release();
  }
  await expect.poll(read, { timeout: 60_000 }).toMatchObject({ model: "lite", style: "ds", selection: "settings",
    bar: colorPixel(FAVORITE_COLORS[4]), transitioning: false });
  await model.selectOption("dsi");
  await expect.poll(read, { timeout: 60_000 }).toMatchObject({ ...dsi, selection: "settings" });
  expect(await page.evaluate(() => (window as any).__dualscreen.modelScreenSounds)).not.toContain("boot");
});

test("PictureChat remains the same open app across a model switch", async ({ page }) => {
  test.setTimeout(180_000);
  await openConsole(page, "lite");
  await page.evaluate(() => {
    const debug = (window as any).__dualscreen;
    debug.system.powerOn("picturechat");
    debug.originalChat = debug.app;
  });
  await page.waitForFunction(() => (window as any).__dualscreen.currentNet().status === "online");
  await page.evaluate(() => {
    const { system } = (window as any).__dualscreen;
    system.button("A", true);
    system.button("A", false);
  });
  await page.waitForFunction(() => (window as any).__dualscreen.currentNet().room === 0);
  await openConsoleMenu(page);
  await page.getByLabel("Console model").selectOption("dsi");
  await expect.poll(() => readScreen(page), { timeout: 60_000 }).toMatchObject({ model: "dsi", route: "picturechat" });
  expect(await page.evaluate(() => {
    const debug = (window as any).__dualscreen;
    return [debug.app === debug.originalChat, debug.currentNet().room];
  })).toEqual([true, 0]);
  await page.evaluate(() => (window as any).__dualscreen.system.launch("menu"));
  await expect.poll(() => readScreen(page)).toMatchObject({ model: "dsi", style: "dsi", border: [169, 181, 192, 255] });
});
