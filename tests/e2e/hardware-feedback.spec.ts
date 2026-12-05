import { expect, test, type Page } from "@playwright/test";
import { syntheticNds } from "./fixtures";
import { openConsoleMenu, useLowGraphics } from "./helpers";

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
  const p = await page.evaluate(() => (window as any).__dualscreen.projectScreens({ x: 372, y: 61 }).touchPoint);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move(p.x + 2, p.y + 2, { steps: 4 });
  await page.mouse.up();
}

test("buttons have distinct press and release cues, with optional vibration", async ({ page }) => {
  test.setTimeout(100_000);
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  await observe(page);
  await pressLiteA(page);
  await expect.poll(() => values(page, "sound")).toEqual([2438, 1908]);
  expect(await values(page, "vibrate")).toEqual([6]);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await pressLiteA(page);
  expect(await values(page, "vibrate")).toEqual([6]);
  expect(await values(page, "sound")).toEqual([2438, 1908, 2438, 1908]);

  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.evaluate(() => Object.defineProperty(navigator, "vibrate", { configurable: true, value: undefined }));
  await pressLiteA(page);
  await page.evaluate(() => Object.defineProperty(navigator, "vibrate", { configurable: true, value: () => { throw Error("Disabled by embedder"); } }));
  await pressLiteA(page);
  expect(await values(page, "sound")).toHaveLength(8);
  expect(errors).toEqual([]);

  await openConsoleMenu(page);
  await page.getByTestId("games-chip").click();
  await page.getByRole("button", { name: "Controls", exact: true }).click();
  await page.getByRole("checkbox", { name: "Hardware vibration" }).uncheck();
  await page.reload();
  await expect(page.locator(".startup-scene.live .stage canvas")).toBeVisible({ timeout: 60_000 });
  await pressLiteA(page);
  await expect.poll(() => values(page, "sound")).toEqual([2438, 1908]);
  expect(await values(page, "vibrate")).toEqual([]);
});

test("rolling a held D-pad to a new direction stays quiet", async ({ page }) => {
  test.setTimeout(90_000);
  await observe(page);
  const [up, right] = await page.evaluate(() => [{ x: -86, y: 52 }, { x: -63, y: 74 }].map(p =>
    (window as any).__dualscreen.projectScreens(p).touchPoint));
  await page.mouse.move(up.x, up.y);
  await page.mouse.down();
  await page.mouse.move(right.x, right.y, { steps: 10 });
  await page.mouse.up();
  expect(await values(page, "vibrate")).toEqual([6]);
  await expect.poll(() => values(page, "sound")).toEqual([2438, 1908]);
});

test("the lid clicks at its rest only after a completed physical gesture", async ({ page }) => {
  test.setTimeout(100_000);
  await observe(page);
  const center = () => page.evaluate(() => (window as any).__dualscreen.projectScreens().touchPoint);
  const closeLid = async () => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.getByRole("button", { name: "Close lid" }).click();
    await expect.poll(() => page.evaluate(() => (window as any).__dualscreen.system.lidOpen)).toBe(false);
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
  expect(await values(page, "sound")).toEqual([1134]);

  // Release the same short drag that the blur cancelled above. There is no second
  // click while the pointer is held, and the selected stop gets exactly one cue.
  await closeLid();
  await dragClosedLid();
  expect(await values(page, "vibrate")).toEqual([12]);
  await page.mouse.up();
  await expect.poll(() => values(page, "vibrate"), { timeout: 12_000 }).toEqual([12, 12]);
  expect(await values(page, "sound")).toEqual([1134, 890]);
});

test("physical cartridge seating emits once after travel and stays silent on restore", async ({ page }) => {
  test.setTimeout(110_000);
  await observe(page);
  await openConsoleMenu(page);
  await page.getByTestId("games-chip").click();
  await page.getByTestId("games-file").setInputFiles({
    name: "test.nds", mimeType: "application/octet-stream", buffer: syntheticNds("SEATED", "ZST1"),
  });
  const insert = page.getByTestId("games-insert");
  await expect(insert).toBeEnabled();
  const start = await page.evaluate(() => performance.now());
  await insert.click();
  await expect.poll(() => values(page, "vibrate"), { timeout: 30_000 }).toEqual([10]);
  expect(await values(page, "sound")).toEqual([2417, 1813]);
  const after = await page.evaluate(() => (window as any).__physical[0].time);
  expect(after - start).toBeGreaterThan(450);
  await expect.poll(() => page.evaluate(() => !!(window as any).__dualscreen.library.getState().insertedId)).toBe(true);
  await page.reload();
  await expect(page.locator(".startup-scene.live .stage canvas")).toBeVisible({ timeout: 60_000 });
  expect(await values(page, "vibrate")).toEqual([]);
  expect(await values(page, "sound")).toEqual([]);
});

for (const model of ["dsi", "dsixl"] as const) {
  test(`${model} SELECT and the physical rocker adjust five backlight steps without changing volume`, async ({ page }) => {
    test.skip(process.env.VITE_SCENE_HOOK !== "1", "Positions the camera at the physical left-side buttons.");
    test.setTimeout(90_000);
    await page.addInitScript(model => {
      if (localStorage.getItem("dualscreen:v1")) return;
      localStorage.setItem("dualscreen:graphics", JSON.stringify({ preset: "low", overrides: {} }));
      localStorage.setItem("dualscreen:v1", JSON.stringify({ state: { hardware: { model } }, version: 5 }));
    }, model);
    await page.goto("/?s=ROCKER");
    await page.waitForFunction(() => (window as any).__scene?.rendered);
    await openConsoleMenu(page);
    await page.getByTestId("power-on").click();
    await page.waitForFunction(() => (window as any).__dualscreen.system.awake);
    const rocker = await page.evaluate(() => {
      const firmware = (window as any).__dualscreen.app;
      const receive = firmware.button.bind(firmware);
      (window as any).selectEvents = [];
      firmware.button = (key: string, down: boolean, cancelled = false) => {
        if (key === "SELECT") (window as any).selectEvents.push([down, cancelled]);
        receive(key, down, cancelled);
      };
      const { model, camera, controls, gl } = (window as any).__scene;
      controls.dispatchEvent({ type: "start" });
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
      const { system } = (window as any).__dualscreen;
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

    await openConsoleMenu(page);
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

test.describe("two-finger DSi hardware controls", () => {
  test.use({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });

  test("an exposed SELECT and rocker keep both contacts, while other pairs move the camera", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium" || process.env.VITE_SCENE_HOOK !== "1", "Uses Chromium trusted multi-touch and instrumented 3D projections.");
    await useLowGraphics(page);
    await page.addInitScript(() => {
      localStorage.setItem("dualscreen:v1", JSON.stringify({ state: { hardware: { model: "dsi" } }, version: 5 }));
    });
    await page.goto("/?s=TOUCHCHORD");
    await page.waitForFunction(() => (window as any).__scene?.rendered);
    await openConsoleMenu(page);
    await page.getByTestId("power-on").tap();
    const pts = await page.evaluate(() => {
      const { model, camera, controls, gl } = (window as any).__scene;
      // A left-front angle exposes the face SELECT and the left-side rocker together.
      controls.dispatchEvent({ type: "start" });
      const d = camera.position.distanceTo(controls.target);
      camera.position.set(-0.507, 0.616, 0.604).normalize().multiplyScalar(d).add(controls.target);
      controls.update();
      camera.updateMatrixWorld();
      const rect = gl.domElement.getBoundingClientRect();
      const center = (key: string, id: string) => {
        const mesh = model.getObjectsByProperty("isMesh", true).find((m: any) => m.userData[key] === id);
        mesh.geometry.computeBoundingBox();
        const p = mesh.localToWorld(mesh.geometry.boundingBox.getCenter(mesh.position.clone())).project(camera);
        return { x: rect.left + (1 + p.x) * rect.width / 2, y: rect.top + (1 - p.y) * rect.height / 2 };
      };
      const { x, y } = (window as any).__dualscreen.projectScreens({ x: 128, y: 96 }).touchPoint;
      return { select: center("button", "SELECT"), rocker: center("control", "volume-down"), lcd: { x, y } };
    });

    const cdp = await page.context().newCDPSession(page);
    const contact = (type: "touchStart" | "touchEnd" | "touchMove", id: number, point: { x: number; y: number }) =>
      cdp.send("Input.dispatchTouchEvent", { type, touchPoints: [{ id, ...point }] });
    const state = () => page.evaluate(() => {
      const { system } = (window as any).__dualscreen;
      return [system.heldButtons.has("SELECT"), system.brightness + 1, (window as any).__scene.controls.enabled];
    });
    for (const firstRelease of ["rocker", "select"] as const) {
      const before = await state();
      await contact("touchStart", 1, pts.select);
      await contact("touchStart", 2, pts.rocker);
      const level = Number(before[1]) - 1;
      expect(await state()).toEqual([true, level, false]);
      const rockerFirst = firstRelease === "rocker";
      await contact("touchEnd", rockerFirst ? 2 : 1, pts[firstRelease]);
      expect(await state()).toEqual([rockerFirst, level, false]);
      await contact("touchEnd", rockerFirst ? 1 : 2, rockerFirst ? pts.select : pts.rocker);
      expect(await state()).toEqual([false, level, true]);
    }

    await contact("touchStart", 1, pts.select);
    await contact("touchStart", 2, pts.rocker);
    await contact("touchStart", 3, pts.rocker);
    expect(await state()).toEqual([true, 2, false]);
    // Focus a browsing context to generate a browser blur while contacts are still down.
    await page.evaluate(() => {
      const frame = document.body.appendChild(document.createElement("iframe"));
      frame.contentWindow!.focus();
      frame.remove();
    });
    expect(await state()).toEqual([false, 2, true]);
    await contact("touchStart", 4, pts.select);
    expect(await state()).toEqual([true, 2, false]);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });

    // A keyboard SELECT cannot turn the LCD finger into the chord's SELECT owner.
    await page.keyboard.down("ShiftRight");
    await contact("touchStart", 1, pts.lcd);
    await contact("touchStart", 2, pts.rocker);
    expect(await state()).toEqual([true, 2, false]);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.keyboard.up("ShiftRight");
    expect(await state()).toEqual([false, 2, true]);

    await contact("touchStart", 1, pts.select);
    await contact("touchStart", 2, pts.lcd);
    expect(await state()).toEqual([false, 2, false]);
    const position = () => page.evaluate(() => (window as any).__scene.camera.position.toArray());
    const beforeOrbit = await position();
    await contact("touchMove", 2, { x: pts.lcd.x + 30, y: pts.lcd.y });
    await expect.poll(position).not.toEqual(beforeOrbit);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });

    const lock = page.getByRole("button", { name: "Lock camera", exact: true });
    await lock.tap();
    await expect(lock).toHaveAttribute("aria-pressed", "true");
    await expect.poll(state).toEqual([false, 2, false]);
    const locked = await position();
    await contact("touchStart", 1, { x: 80, y: 200 });
    await contact("touchStart", 2, { x: 130, y: 200 });
    await contact("touchMove", 2, { x: 170, y: 230 });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    expect(await position()).toEqual(locked);
  });
});
