import { expect, test, type Page } from "@playwright/test";
import { fileURLToPath } from "node:url";

/**
 * The authentic flow on our own homebrew test ROM (tests/fixtures/roms,
 * zlib): import → card → insert → menu → launch → play on the console's
 * screens → saves persist across refresh, eject and power off.
 * Cell layout of the ROM: tests/fixtures/roms/LAYOUT.md.
 */
const ROM = fileURLToPath(new URL("../fixtures/roms/dist/dual-screen-input.nds", import.meta.url));
const LABEL = "PCTDUALSCRN";

async function boot(page: Page) {
  await page.addInitScript(() => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem("pictochat:v1", JSON.stringify({ state: { profile: { nickname: "Tester", color: 4, message: "", birthMonth: 1, birthDay: 1, configured: true }, view: "flat", model: "lite" }, version: 4 }));
  });
  await page.goto("/?s=GAMETEST");
  await page.waitForFunction(() => (window as any).__pictochat);
  await page.evaluate(() => {
    const s = (window as any).__pictochat.system;
    if (s.power === "off") s.powerOn();
    s.launch("menu");
  });
}

async function importAndInsert(page: Page) {
  await page.getByTestId("games-chip").click();
  await page.getByTestId("games-file").setInputFiles(ROM);
  await expect(page.getByTestId("games-card")).toHaveCount(1);
  await page.getByTestId("games-insert").click();
  await expect.poll(() => page.evaluate(() => (window as any).__pictochat.system.cartridge?.label)).toBe(LABEL);
  await page.getByTestId("games-chip").click(); // close the panel
}

/** Tap the DS card item in the system menu, as a user would. */
async function launchFromMenu(page: Page) {
  await page.evaluate(() => {
    const s = (window as any).__pictochat.system;
    s.touch({ phase: "down", x: 128, y: 30 });
    s.touch({ phase: "up", x: 128, y: 30 });
  });
  await expect.poll(() => page.evaluate(() => (window as any).__pictochat.app?.state?.phase), { timeout: 20_000 }).toBe("running");
  // The console ignores input during the menu's fade-in, like the firmware.
  await expect.poll(() => page.evaluate(() => (window as any).__pictochat.system.transitioning)).toBe(false);
}

/** Read fixture cells straight from the console's own screen canvases. */
async function cells(page: Page) {
  return page.evaluate(() => {
    const s = (window as any).__pictochat.system;
    const px = (screen: "top" | "bottom") => s.screens[screen].ctx.getImageData(0, 0, 256, 192).data as Uint8ClampedArray;
    const top = px("top");
    const bottom = px("bottom");
    const at = (d: Uint8ClampedArray, col: number, row: number) => (((row * 16 + 8) * 256) + col * 16 + 8) * 4;
    const on = (d: Uint8ClampedArray, col: number, row: number) => { const i = at(d, col, row); return Math.max(d[i], d[i + 1], d[i + 2]) > 128; };
    const green = (d: Uint8ClampedArray, col: number, row: number) => { const i = at(d, col, row); return d[i + 1] > 160 && d[i] < 96 && d[i + 2] < 96; };
    const blue = (d: Uint8ClampedArray, col: number, row: number) => { const i = at(d, col, row); return d[i + 2] > 160 && d[i] < 96 && d[i + 1] < 96; };
    const red = (d: Uint8ClampedArray, col: number, row: number) => { const i = at(d, col, row); return d[i] > 160 && d[i + 1] < 96 && d[i + 2] < 96; };
    const num = (d: Uint8ClampedArray, row: number, col0: number, bits: number) => { let v = 0; for (let b = 0; b < bits; b++) v = (v << 1) | (on(d, col0 + b, row) ? 1 : 0); return v; };
    return {
      frame: num(top, 8, 0, 16),
      aHeld: green(bottom, 0, 0),
      bHeld: green(bottom, 1, 0),
      touchDown: green(bottom, 12, 0),
      lidClosed: green(bottom, 13, 0),
      touchX: num(bottom, 1, 0, 8),
      touchY: num(bottom, 1, 8, 8),
      saveCounter: num(bottom, 2, 0, 16),
      saveAtBoot: green(bottom, 0, 3) ? "valid" : blue(bottom, 0, 3) ? "blank" : red(bottom, 0, 3) ? "corrupt" : "other",
    };
  });
}

async function pressA(page: Page, times: number) {
  for (let i = 0; i < times; i++) {
    await page.evaluate(() => (window as any).__pictochat.system.button("A", true));
    await expect.poll(async () => (await cells(page)).aHeld).toBe(true);
    await page.evaluate(() => (window as any).__pictochat.system.button("A", false));
    await expect.poll(async () => (await cells(page)).aHeld).toBe(false);
  }
}

async function storedSaveCounter(page: Page): Promise<number | null> {
  return page.evaluate(async () => {
    const lib = (window as any).__pictochat.library.getState();
    const gameId = lib.cartridges[0]?.gameId;
    if (!gameId) return null;
    const rec = await (window as any).__pictochat.getLibrary().readSave(gameId);
    if (!rec) return null;
    const d: Uint8Array = rec.data;
    // "PCT1" + u32 LE counter at offset 0.
    if (d[0] !== 0x50 || d[1] !== 0x43 || d[2] !== 0x54 || d[3] !== 0x31) return -1;
    return d[4] | (d[5] << 8) | (d[6] << 16) | (d[7] << 24);
  });
}

test.describe("native games", () => {
  test.skip(({ baseURL }) => !baseURL, "needs the app server");

  test("keyboard remapping reaches the game, preserves a held input, and survives reload", async ({ page }) => {
    const controlsDownloads: string[] = [];
    page.on("request", (request) => {
      if (/\/assets\/Controls-[^/]+\.js$/.test(new URL(request.url()).pathname)) controlsDownloads.push(request.url());
    });
    await boot(page);
    await importAndInsert(page);
    await launchFromMenu(page);

    const chip = page.getByTestId("games-chip");
    const openControls = page.getByRole("button", { name: "Controls", exact: true });
    const controls = page.getByRole("dialog", { name: "Controls" });
    const keyA = (key: string) => controls.getByRole("button", { name: `Keyboard A, ${key}`, exact: true });
    const heldA = async () => (await cells(page)).aHeld;

    await page.keyboard.down("x");
    await expect.poll(heldA).toBe(true);
    await chip.click();
    expect(controlsDownloads).toEqual([]);
    await openControls.press("Enter");
    await expect(controls.getByRole("heading")).toBeFocused();
    expect(controlsDownloads).toHaveLength(1);
    await keyA("X").click();
    await page.keyboard.press("Escape");
    await expect(keyA("X")).toBeFocused();
    await keyA("X").press("Enter");
    await page.keyboard.press("Tab");
    await expect(keyA("X")).toHaveAttribute("aria-pressed", "false");
    await keyA("X").press("Enter");
    await page.keyboard.press("z");
    await expect(keyA("Z")).toBeFocused();
    await expect(controls.getByRole("button", { name: "Keyboard B, X", exact: true })).toBeVisible();
    expect(await heldA()).toBe(true);
    await page.keyboard.up("x");
    await expect.poll(heldA).toBe(false);

    await keyA("Z").click();
    await page.keyboard.press("k");
    await expect(keyA("K")).toBeFocused();
    await controls.getByLabel("Controller A", { exact: true }).selectOption("0");
    await expect(controls.getByLabel("Controller B", { exact: true })).toHaveValue("1");
    await controls.getByRole("button", { name: "Back to game cards" }).click();
    await expect(openControls).toBeFocused();
    await openControls.press("Escape");
    await expect(chip).toBeFocused();
    await page.keyboard.down("x");
    await expect.poll(async () => (await cells(page)).bHeld).toBe(true);
    expect(await heldA()).toBe(false);
    await page.keyboard.up("x");
    await page.keyboard.down("k");
    await expect.poll(heldA).toBe(true);
    await page.keyboard.up("k");
    await expect.poll(heldA).toBe(false);

    await boot(page);
    await expect.poll(() => page.evaluate(() => (window as any).__pictochat.system.cartridge?.label)).toBe(LABEL);
    await launchFromMenu(page);
    await page.keyboard.down("k");
    await expect.poll(heldA).toBe(true);
    await page.keyboard.up("k");
    await expect.poll(heldA).toBe(false);
    await chip.click();
    await openControls.click();
    await expect(keyA("K")).toBeVisible();
    await expect(controls.getByLabel("Controller A", { exact: true })).toHaveValue("0");
    await controls.getByRole("button", { name: "Reset to defaults" }).click();
    await expect(keyA("X")).toBeVisible();
    await expect(controls.getByLabel("Controller A", { exact: true })).toHaveValue("1");
    await chip.click();
    await page.keyboard.down("x");
    await expect.poll(heldA).toBe(true);
    await page.keyboard.up("x");
    await expect.poll(heldA).toBe(false);

    await page.getByRole("button", { name: "A", exact: true }).hover();
    await page.mouse.down();
    await expect.poll(heldA).toBe(true);
    await page.mouse.up();
    await expect.poll(heldA).toBe(false);
  });

  test("a played game starts again offline after a full reload", async ({ context, page }) => {
    await boot(page);
    await importAndInsert(page);
    await launchFromMenu(page);
    await pressA(page, 1);
    await expect.poll(() => storedSaveCounter(page)).toBe(1);
    await expect.poll(() => page.evaluate(async () => {
      const name = (await caches.keys()).find((key) => key.startsWith("pictochat:offline:"));
      if (!name) return false;
      const paths = (await (await caches.open(name)).keys()).map((request) => new URL(request.url).pathname);
      return paths.some((path) => /\/cores\/melonds\/melonds(?:-simd)?\.wasm$/.test(path))
        && paths.some((path) => /\/cores\/melonds\/melonds(?:-simd)?\.mjs$/.test(path))
        && paths.some((path) => /\/audio\.worklet-[\w-]+\.js$/.test(path));
    })).toBe(true);

    await context.setOffline(true);
    await boot(page);
    await expect.poll(() => page.evaluate(() => (window as any).__pictochat.system.cartridge?.label)).toBe(LABEL);
    await launchFromMenu(page);
    await expect.poll(async () => (await cells(page)).saveCounter).toBe(1);
    await pressA(page, 1);
    await expect.poll(() => storedSaveCounter(page)).toBe(2);
  });

  test("import → insert → launch → play on the console screens → save survives refresh", async ({ page }) => {
    const outbound: string[] = [];
    page.on("request", (r) => outbound.push(`${r.method()} ${new URL(r.url()).pathname} ${r.postData() ?? ""}`));
    page.on("websocket", (ws) => ws.on("framesent", (f) => outbound.push(String(f.payload))));

    await boot(page);
    await importAndInsert(page);
    await launchFromMenu(page);

    // Wait for the ROM's bottom-screen boot marker before sampling its top-screen counter.
    await expect.poll(async () => (await cells(page)).saveAtBoot, { timeout: 10_000 }).toBe("blank");
    const f0 = (await cells(page)).frame;
    await expect.poll(async () => (await cells(page)).frame, { timeout: 10_000 }).not.toBe(f0);

    // Touch reaches the game at the right coordinates.
    await page.evaluate(() => (window as any).__pictochat.system.touch({ phase: "down", x: 100, y: 60 }));
    await expect.poll(async () => { const c = await cells(page); return c.touchDown && c.touchX === 100 && c.touchY === 60; }).toBe(true);
    await page.evaluate(() => (window as any).__pictochat.system.touch({ phase: "up", x: 100, y: 60 }));
    await expect.poll(async () => (await cells(page)).touchDown).toBe(false);

    // Buttons: each A press makes the ROM write its save.
    await pressA(page, 3);
    await expect.poll(async () => (await cells(page)).saveCounter).toBe(3);
    await expect.poll(() => storedSaveCounter(page), { timeout: 10_000 }).toBe(3);

    // Refresh: the card is still in the slot; launching it restores the save.
    await page.reload();
    await page.waitForFunction(() => (window as any).__pictochat);
    await page.evaluate(() => { const s = (window as any).__pictochat.system; if (s.power === "off") s.powerOn(); s.launch("menu"); });
    await expect.poll(() => page.evaluate(() => (window as any).__pictochat.system.cartridge?.label)).toBe(LABEL);
    await launchFromMenu(page);
    await expect.poll(async () => (await cells(page)).saveAtBoot, { timeout: 10_000 }).toBe("valid");
    expect((await cells(page)).saveCounter).toBe(3);

    // Only the core's own static files were fetched; nothing about the game left the page.
    for (const line of outbound) {
      expect(line).not.toContain(LABEL);
      expect(line).not.toContain("dual-screen-input");
      expect(line.startsWith("POST") || line.startsWith("PUT")).toBe(false);
    }
  });

  test("pulling the card mid-game flushes the save, then shows the hardware error", async ({ page }) => {
    await boot(page);
    await importAndInsert(page);
    await launchFromMenu(page);
    await pressA(page, 2);
    await expect.poll(async () => (await cells(page)).saveCounter).toBe(2);
    // Eject immediately, before the periodic save poll could run.
    await page.getByTestId("games-chip").click();
    await page.getByTestId("games-eject").click();
    await expect.poll(() => page.evaluate(() => (window as any).__pictochat.system.activeAppId)).toBe("card-error");
    await expect.poll(() => storedSaveCounter(page)).toBe(2);
  });

  test("power off mid-game keeps the save; lid closes in the game", async ({ page }) => {
    await boot(page);
    await importAndInsert(page);
    await launchFromMenu(page);

    await page.evaluate(() => (window as any).__pictochat.system.setLid(false));
    await expect.poll(async () => (await cells(page)).lidClosed).toBe(true);
    await page.evaluate(() => (window as any).__pictochat.system.setLid(true));
    await expect.poll(async () => (await cells(page)).lidClosed).toBe(false);

    await pressA(page, 1);
    await expect.poll(async () => (await cells(page)).saveCounter).toBe(1);
    await page.evaluate(() => (window as any).__pictochat.system.powerOffNow());
    await expect.poll(() => storedSaveCounter(page)).toBe(1);

    // PictoChat still works afterwards (no game dependency).
    await page.evaluate(() => { const s = (window as any).__pictochat.system; s.powerOn(); s.launch("pictochat"); });
    await expect.poll(() => page.evaluate(() => (window as any).__pictochat.system.activeAppId)).toBe("pictochat");
  });
});

test.describe("game lifecycle", () => {
  test("switching console model mid-game keeps the game running and saving", async ({ page }) => {
    await boot(page);
    await importAndInsert(page);
    await launchFromMenu(page);
    await page.getByLabel("Console model").selectOption("dsi");
    await expect.poll(() => page.evaluate(() => (window as any).__pictochat.app?.state?.phase)).toBe("running");
    const f0 = (await cells(page)).frame;
    await expect.poll(async () => (await cells(page)).frame).not.toBe(f0);
    await pressA(page, 1);
    await expect.poll(() => storedSaveCounter(page), { timeout: 10_000 }).toBe(1);
    await page.getByLabel("Console model").selectOption("lite");
    await expect.poll(() => page.evaluate(() => (window as any).__pictochat.app?.state?.phase)).toBe("running");
  });

  test("a hidden tab pauses the game; showing it resumes", async ({ page }) => {
    await boot(page);
    await importAndInsert(page);
    await launchFromMenu(page);
    const setHidden = (hidden: boolean) => page.evaluate((h) => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => h });
      document.dispatchEvent(new Event("visibilitychange"));
    }, hidden);
    await setHidden(true);
    await expect.poll(() => page.evaluate(() => (window as any).__pictochat.app.state.paused)).toBe(true);
    await page.waitForTimeout(250); // frames already posted by the worker still land
    const f0 = (await cells(page)).frame;
    await page.waitForTimeout(500);
    expect((await cells(page)).frame).toBe(f0);
    await setHidden(false);
    await expect.poll(async () => (await cells(page)).frame).not.toBe(f0);
  });

  test("a full disk is reported to the player and the save lands once space is back", async ({ page }) => {
    await boot(page);
    await importAndInsert(page);
    await launchFromMenu(page);
    await page.evaluate(() => {
      const lib = (window as any).__pictochat.getLibrary();
      (window as any).__realWriteSave = lib.writeSave;
      lib.writeSave = async () => { const e = new Error("There is not enough browser storage for this operation."); (e as any).code = "quota"; throw e; };
    });
    await pressA(page, 1);
    await expect(page.getByTestId("games-chip")).toContainText("⚠", { timeout: 10_000 });
    await page.getByTestId("games-chip").click();
    await expect(page.getByTestId("games-save-error")).toContainText("out of storage space");
    // Space is back: the next poll retries without the game writing again.
    await page.evaluate(() => { const lib = (window as any).__pictochat.getLibrary(); lib.writeSave = (window as any).__realWriteSave; });
    await expect(page.getByTestId("games-save-error")).toHaveCount(0, { timeout: 10_000 });
    await expect.poll(() => storedSaveCounter(page)).toBe(1);
  });

  test("a card whose game data is gone shows an error on the console, not a crash", async ({ page }) => {
    await boot(page);
    await importAndInsert(page);
    await page.evaluate(() => { (window as any).__pictochat.getLibrary().readRom = async () => null; });
    await page.evaluate(() => {
      const s = (window as any).__pictochat.system;
      s.touch({ phase: "down", x: 128, y: 30 });
      s.touch({ phase: "up", x: 128, y: 30 });
    });
    await expect.poll(() => page.evaluate(() => (window as any).__pictochat.app?.state?.phase)).toBe("error");
    expect(await page.evaluate(() => (window as any).__pictochat.app.state.message.detail)).toMatch(/missing/);
    // The bottom screen shows the explanation (not blank).
    const lit = await page.evaluate(() => {
      const d = (window as any).__pictochat.system.screens.bottom.ctx.getImageData(0, 0, 256, 192).data;
      let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 100) n++; return n;
    });
    expect(lit).toBeGreaterThan(50);
  });

  test("an emulator crash keeps the last save and asks for a power cycle", async ({ page }) => {
    await boot(page);
    await importAndInsert(page);
    await launchFromMenu(page);
    await pressA(page, 1);
    await expect.poll(async () => (await cells(page)).saveCounter).toBe(1);
    // Simulated: the core's worker reports a fatal error (as a wasm trap would).
    await page.evaluate(() => (window as any).__pictochat.app.core.fail(new Error("RuntimeError: unreachable")));
    await expect.poll(() => page.evaluate(() => (window as any).__pictochat.app?.state?.phase)).toBe("error");
    await expect.poll(() => storedSaveCounter(page)).toBe(1);
    // Power cycle and play again.
    await page.evaluate(() => { const s = (window as any).__pictochat.system; s.powerOffNow(); s.powerOn(); s.launch("menu"); });
    await launchFromMenu(page);
    await expect.poll(async () => (await cells(page)).saveAtBoot, { timeout: 10_000 }).toBe("valid");
  });
});
