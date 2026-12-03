import { expect, test, type Page } from "@playwright/test";
import type { ConsoleModel } from "../../client/src/store/profile";
import type { System } from "../../client/src/os/System";
import { FAVORITE_COLORS } from "@pictochat/shared";

async function openConsole(page: Page, model: ConsoleModel) {
  await page.addInitScript((selected) => {
    localStorage.setItem("pictochat:v1", JSON.stringify({ state: {
      profile: { nickname: "Tester", color: 4, message: "", birthMonth: 1, birthDay: 1, configured: true },
      hardware: { model: selected, shell: selected === "dsi" ? "matte-black" : "polar-white" },
    }, version: 4 }));
  }, model);
  await page.goto("/?s=SCREENS");
  await expect(page.locator(".startup-scene.live")).toBeVisible({ timeout: 60_000 });
}

async function readScreen(page: Page) {
  return page.evaluate(() => {
    const { system }: { system: System } = (window as any).__pictochat;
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
  test.setTimeout(180_000); // Software WebGL can compile each model slowly on shared runners.
  let release!: () => void;
  const hold = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/assets/DSLite-*.js", async (route) => {
    await hold;
    await route.continue();
  });
  await openConsole(page, "dsi");
  await page.evaluate(() => {
    const debug = (window as any).__pictochat;
    debug.system.powerOn("menu");
    debug.system.frame(0.3, 0);
    debug.modelScreenSounds = [];
    debug.system.onSound((sound: string) => debug.modelScreenSounds.push(sound));
    debug.system.button("RIGHT", true);
    debug.system.button("RIGHT", false);
  });
  const read = () => readScreen(page);
  await expect.poll(read).toMatchObject({ model: "dsi", style: "dsi", selection: "settings", border: [169, 181, 192, 255] });
  const model = page.getByLabel("Console model");
  await model.selectOption("lite");
  expect(await read()).toMatchObject({ model: "dsi", style: "dsi", selection: "settings" });
  release();
  await expect.poll(read, { timeout: 60_000 }).toMatchObject({ model: "lite", style: "ds", selection: "settings",
    bar: colorPixel(FAVORITE_COLORS[4]), transitioning: false });
  await model.selectOption("dsi");
  await expect.poll(read, { timeout: 60_000 }).toMatchObject({ model: "dsi", style: "dsi", selection: "settings",
    border: [169, 181, 192, 255], transitioning: false });
  expect(await page.evaluate(() => (window as any).__pictochat.modelScreenSounds)).not.toContain("boot");
});

test("PictoChat remains the same open app across a model switch", async ({ page }) => {
  test.setTimeout(180_000); // Software WebGL can compile each model slowly on shared runners.
  await openConsole(page, "lite");
  await page.evaluate(() => {
    const debug = (window as any).__pictochat;
    debug.system.powerOn("pictochat");
    debug.originalChat = debug.app;
  });
  await page.waitForFunction(() => (window as any).__pictochat.currentNet().status === "online");
  await page.evaluate(() => {
    const { system } = (window as any).__pictochat;
    system.button("A", true);
    system.button("A", false);
  });
  await page.waitForFunction(() => (window as any).__pictochat.currentNet().room === 0);
  await page.getByLabel("Console model").selectOption("dsi");
  await expect.poll(() => readScreen(page), { timeout: 60_000 }).toMatchObject({ model: "dsi", route: "pictochat" });
  expect(await page.evaluate(() => {
    const debug = (window as any).__pictochat;
    return [debug.app === debug.originalChat, debug.currentNet().room];
  })).toEqual([true, 0]);
  await page.evaluate(() => (window as any).__pictochat.system.launch("menu"));
  await expect.poll(() => readScreen(page)).toMatchObject({ model: "dsi", style: "dsi", border: [169, 181, 192, 255] });
});
