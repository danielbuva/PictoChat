import { expect, test, type Page } from "@playwright/test";
import { syntheticNds } from "./fixtures";
import { useLowGraphics } from "./helpers";

// A desktop browser has no handset actuator. Observe requests while keeping the audio graph real.
async function observe(page: Page) {
  await useLowGraphics(page);
  await page.addInitScript(() => {
    const log: { kind: string; value: number; time: number }[] = [];
    (window as any).__physical = log;
    Object.defineProperty(navigator, "vibrate", { configurable: true, value: (value: number) => {
      log.push({ kind: "vibrate", value, time: performance.now() }); return true;
    } });
    const connect = BiquadFilterNode.prototype.connect;
    Object.defineProperty(BiquadFilterNode.prototype, "connect", { configurable: true, value: function(this: BiquadFilterNode, ...args: unknown[]) {
      log.push({ kind: "sound", value: Math.round(this.frequency.value), time: performance.now() });
      return Reflect.apply(connect, this, args);
    } });
  });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/?s=CUES");
  await expect(page.locator(".startup-scene.live .stage canvas")).toBeVisible({ timeout: 60_000 });
}
const values = (page: Page, kind: string): Promise<number[]> => page.evaluate(kind =>
  (window as any).__physical.filter((e: { kind: string }) => e.kind === kind).map((e: { value: number }) => e.value), kind);

async function pressLiteA(page: Page) {
  // The 3D projection also extrapolates off the lower LCD into the face-button cluster.
  const p = await page.evaluate(() => (window as any).__pictochat.projectScreens({ x: 372, y: 61 }).touchPoint);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move(p.x + 2, p.y + 2, { steps: 4 });
  await page.mouse.up();
}

test("physical button feedback is one-shot, optional and safe without vibration", async ({ page }) => {
  test.setTimeout(100_000);
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  await observe(page);
  await pressLiteA(page);
  expect(await values(page, "sound")).toEqual([2438]);
  expect(await values(page, "vibrate")).toEqual([6]);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await pressLiteA(page);
  expect(await values(page, "vibrate")).toEqual([6]);
  expect(await values(page, "sound")).toEqual([2438, 2438]);

  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.evaluate(() => Object.defineProperty(navigator, "vibrate", { configurable: true, value: undefined }));
  await pressLiteA(page);
  await page.evaluate(() => Object.defineProperty(navigator, "vibrate", { configurable: true, value: () => { throw Error("Disabled by embedder"); } }));
  await pressLiteA(page);
  expect(await values(page, "sound")).toHaveLength(4);
  expect(errors).toEqual([]);

  await page.getByTestId("games-chip").click();
  await page.getByRole("button", { name: "Controls", exact: true }).click();
  await page.getByRole("checkbox", { name: "Hardware sounds and vibration" }).uncheck();
  await page.reload();
  await expect(page.locator(".startup-scene.live .stage canvas")).toBeVisible({ timeout: 60_000 });
  await pressLiteA(page);
  expect(await values(page, "sound")).toEqual([]);
  expect(await values(page, "vibrate")).toEqual([]);
});

test("rolling a held D-pad to a new direction stays quiet", async ({ page }) => {
  test.setTimeout(90_000);
  await observe(page);
  const [up, right] = await page.evaluate(() => [{ x: -86, y: 52 }, { x: -63, y: 74 }].map(p =>
    (window as any).__pictochat.projectScreens(p).touchPoint));
  await page.mouse.move(up.x, up.y);
  await page.mouse.down();
  await page.mouse.move(right.x, right.y, { steps: 10 });
  await page.mouse.up();
  expect(await values(page, "vibrate")).toEqual([6]);
  expect(await values(page, "sound")).toEqual([2438]);
});

test("the lid clicks at its rest only after a completed physical gesture", async ({ page }) => {
  test.setTimeout(100_000);
  await observe(page);
  const center = () => page.evaluate(() => (window as any).__pictochat.projectScreens().touchPoint);
  const closeLid = async () => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.getByRole("button", { name: "Close lid" }).click();
    await expect.poll(() => page.evaluate(() => (window as any).__pictochat.system.lidOpen)).toBe(false);
    await page.emulateMedia({ reducedMotion: "no-preference" });
  };
  const dragClosedLid = async () => {
    const p = await center();
    await page.mouse.move(p.x, p.y);
    await page.mouse.down();
    await page.mouse.move(p.x + 9, p.y - 7, { steps: 5 });
  };

  await closeLid();
  await dragClosedLid();
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await page.mouse.up();
  expect(await values(page, "vibrate")).toEqual([]);
  // A plain tap on the closed physical shell opens it. The spring needs to land first.
  const closed = await center();
  await page.mouse.move(closed.x, closed.y);
  await page.mouse.down();
  expect(await values(page, "vibrate")).toEqual([]);
  await page.mouse.up();
  await expect.poll(() => values(page, "vibrate"), { timeout: 12_000 }).toEqual([12]);
  expect(await values(page, "sound")).toEqual([890]);

  // Release the same short drag that the blur cancelled above. There is no second
  // click while the pointer is held, and the selected stop gets exactly one cue.
  await closeLid();
  await dragClosedLid();
  expect(await values(page, "vibrate")).toEqual([12]);
  await page.mouse.up();
  await expect.poll(() => values(page, "vibrate"), { timeout: 12_000 }).toEqual([12, 12]);
  expect(await values(page, "sound")).toEqual([890, 890]);
});

test("physical cartridge seating emits once after travel and stays silent on restore", async ({ page }) => {
  test.setTimeout(110_000);
  await observe(page);
  await page.getByTestId("games-chip").click();
  await page.getByTestId("games-file").setInputFiles({
    name: "test.nds", mimeType: "application/octet-stream", buffer: syntheticNds("SEATED", "ZST1"),
  });
  const insert = page.getByTestId("games-insert");
  await expect(insert).toBeEnabled();
  const start = await page.evaluate(() => performance.now());
  await insert.click();
  await expect.poll(() => values(page, "vibrate"), { timeout: 30_000 }).toEqual([10]);
  expect(await values(page, "sound")).toEqual([1813]);
  const after = await page.evaluate(() => (window as any).__physical[0].time);
  expect(after - start).toBeGreaterThan(450);
  await expect.poll(() => page.evaluate(() => !!(window as any).__pictochat.library.getState().insertedId)).toBe(true);
  await page.reload();
  await expect(page.locator(".startup-scene.live .stage canvas")).toBeVisible({ timeout: 60_000 });
  expect(await values(page, "vibrate")).toEqual([]);
  expect(await values(page, "sound")).toEqual([]);
});

for (const model of ["dsi", "dsixl"] as const) {
  test(`${model} SELECT and the physical rocker adjust five backlight steps without changing volume`, async ({ page }) => {
    test.skip(process.env.VITE_SCENE_HOOK !== "1", "Positions the Inspect camera at the real left-side buttons.");
    test.setTimeout(90_000);
    await page.addInitScript(model => {
      if (localStorage.getItem("pictochat:v1")) return;
      localStorage.setItem("pictochat:graphics", JSON.stringify({ preset: "low", overrides: {} }));
      localStorage.setItem("pictochat:v1", JSON.stringify({ state: { hardware: { model } }, version: 5 }));
    }, model);
    await page.goto("/?s=ROCKER");
    await page.waitForFunction(() => (window as any).__scene?.rendered);
    await page.getByTestId("power-on").click();
    await page.waitForFunction(() => (window as any).__pictochat.system.awake);
    await page.getByRole("button", { name: "Inspect", exact: true }).click();
    const rocker = await page.evaluate(() => {
      const firmware = (window as any).__pictochat.app;
      const receive = firmware.button.bind(firmware);
      (window as any).selectEvents = [];
      firmware.button = (key: string, down: boolean, cancelled = false) => {
        if (key === "SELECT") (window as any).selectEvents.push([down, cancelled]);
        receive(key, down, cancelled);
      };
      const { model, camera, controls, gl } = (window as any).__scene;
      const caps = model.getObjectsByProperty("isMesh", true).filter((mesh: any) => /^volume-(up|down)$/.test(mesh.userData.control));
      const centers = caps.map((mesh: any) => {
        mesh.geometry.computeBoundingBox();
        return mesh.localToWorld(mesh.geometry.boundingBox.getCenter(mesh.position.clone()));
      });
      controls.target.copy(centers[0]).lerp(centers[1], 0.5);
      camera.position.copy(controls.target);
      camera.position.x -= 22;
      controls.update();
      camera.updateMatrixWorld();
      const rect = gl.domElement.getBoundingClientRect();
      return Object.fromEntries(caps.map((mesh: any, i: number) => {
        const p = centers[i].project(camera);
        return [mesh.userData.control, { x: rect.left + (1 + p.x) * rect.width / 2, y: rect.top + (1 - p.y) * rect.height / 2 }];
      }));
    });
    const press = (direction: "up" | "down") => {
      const { x, y } = rocker[`volume-${direction}`];
      return page.mouse.click(x, y);
    };
    const state = () => page.evaluate(() => {
      const { system } = (window as any).__pictochat;
      return [system.brightness + 1, system.backlight];
    });
    expect(await state()).toEqual([5, 1]);
    await page.keyboard.down("ShiftRight");
    for (const [level, light] of [[4, 0.8], [3, 0.6], [2, 0.42], [1, 0.25], [1, 0.25]]) {
      await press("down");
      expect(await state()).toEqual([level, light]);
    }
    await press("up");
    expect(await state()).toEqual([2, 0.42]);
    expect(await page.evaluate(() => (window as any).selectEvents)).toEqual([[true, false]]);
    await page.keyboard.up("ShiftRight");
    expect(await page.evaluate(() => (window as any).selectEvents)).toEqual([[true, false], [false, false]]);
    await press("up");
    expect(await state()).toEqual([2, 0.42]);

    await page.getByTestId("toggle-view").click();
    await page.getByRole("button", { name: "System controls", exact: true }).press("Enter");
    const dialog = page.getByRole("dialog", { name: "System controls" });
    await expect(dialog.getByRole("slider", { name: "Volume" })).toHaveValue("56");
    const brightness = dialog.getByRole("slider", { name: "Screen brightness" });
    await expect(brightness).toHaveAttribute("aria-valuetext", "Level 2 of 5");
    await brightness.press("Home");
    await expect(brightness).toHaveAttribute("aria-valuetext", "Level 1 of 5");
    for (const lcd of ["flat-top", "flat-bottom"]) {
      await expect(page.getByTestId(lcd)).toHaveCSS("filter", "brightness(0.25)");
    }
  });
}
