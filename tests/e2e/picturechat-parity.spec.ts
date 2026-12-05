import { expect, type Page } from "@playwright/test";
import { COMPOSE_H, COMPOSE_LINE_H, COMPOSE_W, INK_BLACK, INK_RAINBOW_FIRST, createBitmap, decodeBitmap } from "@dualscreen/shared";
import { KEYBOARDS, K_ENTER } from "../../client/src/apps/picturechat/keyboard";
import { INK_AREA, KB, SIDE_BTNS, TOOLS, CHAT_EXIT, roomRect } from "../../client/src/apps/picturechat/layout";
import { bootIntoPictureChat, center, collectMessages, events, messages, netState, recordEvents, stroke, tap } from "./helpers";
import { test } from "./peers";

const code = () => "PARITY" + Math.random().toString(36).slice(2, 9);
const button = (page: Page, name: string) => page.getByRole("group", { name: "Console buttons" })
  .getByRole("button", { name, exact: true });
const press = (page: Page, name: string) => button(page, name).press("Space");

function overlaid(...layers: number[][]) {
  return [...new Set(layers.flat())].sort((a, b) => a - b);
}

async function joinRoom(page: Page, room = 0) {
  const { x, y } = center(roomRect(room));
  await tap(page, x, y);
  await expect.poll(() => netState(page, "net.room")).toBe(room);
}

async function tapKey(page: Page, mode: "roman" | "kana", key: string) {
  const bounds = KEYBOARDS[mode].keys(false).find((entry) => entry.key === key)!;
  const { x, y } = center(bounds);
  await tap(page, KB.x + x, KB.y + y);
}

const keyboardState = (page: Page) => page.evaluate(() => {
  const { app } = (window as any).__dualscreen.system;
  return {
    mode: app.kbMode,
    shifted: app.shifted,
    text: app.composer.typed.map(({ ch }: { ch: string }) => ch).join(""),
    line: app.composer.cursorLine,
    column: app.composer.cursorX,
  };
});

const draft = (page: Page): Promise<number[]> => page.evaluate(() => {
  const { px } = (window as any).__dualscreen.system.app.composer.bitmap;
  const locations: number[] = [];
  for (let i = 0; i < px.length; i++) if (px[i]) locations.push(i);
  return locations;
});

const scroll = (page: Page): Promise<number> => page.evaluate(() => (window as any).__dualscreen.system.app.scroll);

const tapBoardAction = async (page: Page, id: "send" | "copy") => {
  const { x, y } = center(SIDE_BTNS.find((action) => action.id === id)!.r);
  await tap(page, x, y);
};

test("room buttons and the PictureChat keyboard follow the documented controls", async ({ page }) => {
  await bootIntoPictureChat(page, code(), "A");
  await press(page, "Down");
  await press(page, "A");
  await expect.poll(() => netState(page, "net.room")).toBe(1);

  await press(page, "Right");
  await press(page, "X");
  await expect.poll(() => keyboardState(page)).toMatchObject({ mode: "roman", shifted: true });
  await press(page, "A");
  await expect.poll(() => keyboardState(page)).toMatchObject({ text: "Q", shifted: false });
  await press(page, "B");
  await expect.poll(() => keyboardState(page)).toMatchObject({ text: "" });

  await press(page, "X");
  await press(page, "X");
  await press(page, "A");
  await expect.poll(() => keyboardState(page)).toMatchObject({ text: "Q", shifted: true });
  await press(page, "X");
  await tapKey(page, "roman", K_ENTER);
  await expect.poll(() => keyboardState(page)).toMatchObject({ text: "Q", line: 1, shifted: false });
  const modes = ["accent", "kana", "symbol", "emoji", "roman"];
  for (const mode of modes) {
    await press(page, "Y");
    await expect.poll(() => keyboardState(page)).toMatchObject({ mode });
    if (mode === "kana") {
      await tapKey(page, "kana", "は");
      await press(page, "X");
      await expect.poll(() => keyboardState(page)).toMatchObject({ text: "Qば" });
      await press(page, "X");
      await expect.poll(() => keyboardState(page)).toMatchObject({ text: "Qぱ" });
    }
  }
  await page.keyboard.press("Escape");
  await expect.poll(() => netState(page, "net.room")).toBeNull();
  await press(page, "B");
  await expect.poll(() => page.evaluate(() => (window as any).__dualscreen.system.activeAppId)).toBe("menu");
});

test("START sends, R and L review messages, and SELECT copies or clears by hold length", async ({ page, newPeer }) => {
  const session = code();
  const peer = await newPeer();
  const usualDay = new Date(2026, 5, 1, 12);
  await page.clock.setFixedTime(usualDay);
  await peer.clock.setFixedTime(usualDay);
  await bootIntoPictureChat(page, session, "A");
  await joinRoom(page);
  await collectMessages(page);
  await page.keyboard.type("first");
  const first = await draft(page);
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await messages(page)).length).toBe(1);

  await bootIntoPictureChat(peer, session, "B");
  await joinRoom(peer);
  await expect.poll(() => netState(page, "net.members.length")).toBe(2);
  await collectMessages(peer);

  await page.keyboard.type("second");
  const second = await draft(page);
  await press(page, "Start");
  await expect.poll(async () => (await messages(page)).length).toBe(2);
  await page.keyboard.type("last");
  const last = await draft(page);
  await press(page, "Start");
  await expect.poll(async () => (await messages(peer)).length).toBe(2);
  await expect.poll(async () => (await messages(page)).length).toBe(3);

  await press(page, "R shoulder");
  await expect.poll(() => scroll(page)).toBe(1);
  await press(page, "Select");
  await expect.poll(() => draft(page)).toEqual(second);
  await press(page, "R shoulder");
  await expect.poll(() => scroll(page)).toBe(2); // The peer's entry notice is at the bottom.
  await press(page, "Select");
  await expect.poll(() => draft(page)).toEqual(overlaid(second, first));
  await press(page, "R shoulder");
  await expect.poll(() => scroll(page)).toBe(3);

  await button(page, "L shoulder").focus();
  await page.keyboard.down("Space");
  await expect.poll(() => scroll(page)).toBe(2);
  const r = (await button(page, "R shoulder").boundingBox())!;
  await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
  await page.mouse.down();
  await expect.poll(() => scroll(page)).toBe(0);
  await page.mouse.up();
  await page.keyboard.up("Space");
  await press(page, "Select");
  await expect.poll(() => draft(page)).toEqual(overlaid(second, first, last));

  await button(page, "Select").focus();
  await page.keyboard.down("Space");
  await expect.poll(() => draft(page)).toEqual([]);
  await page.keyboard.up("Space");
  expect(await draft(page)).toEqual([]);
  expect(await netState(page, "net.room")).toBe(0);
  expect(await messages(page)).toHaveLength(3);
});

test("COPY preserves first-line ink and resends the entire message under the copier's name", async ({ page, newPeer }) => {
  const session = code();
  const peer = await newPeer();
  await bootIntoPictureChat(page, session, "Jo", 3, "", "dsi");
  await bootIntoPictureChat(peer, session, "Marguerite");
  await joinRoom(page);
  await joinRoom(peer);
  await collectMessages(page);
  await collectMessages(peer);

  await tapKey(page, "roman", "h");
  const original = await draft(page);
  expect(original.length).toBeGreaterThan(0);
  const down = COMPOSE_LINE_H - Math.floor(original[0] / COMPOSE_W);
  const shifted = original.map(pixel => pixel + down * COMPOSE_W);
  await tapBoardAction(page, "send");
  await expect.poll(async () => (await messages(peer)).length).toBe(1);
  await tapBoardAction(peer, "copy");
  await expect.poll(() => draft(peer)).toEqual(shifted);
  await tapBoardAction(peer, "send");
  await expect.poll(async () => (await messages(page)).length).toBe(2);
  const reply = (await messages(page))[1];
  expect(reply.from.nickname).toBe("Marguerite");
  const translated = createBitmap(COMPOSE_W, 2 * COMPOSE_LINE_H);
  for (const pixel of shifted) translated.px[pixel] = INK_BLACK;
  expect(decodeBitmap(reply.data, reply.w, reply.h)).toEqual(translated);

  // A non-overlapping rainbow drawing stays bit-for-bit identical after Copy and Send.
  const pen = center(TOOLS.find(tool => tool.id === "pen")!.r);
  await tap(page, pen.x, pen.y);
  const line: [number, number][] = [[INK_AREA.x + 100, INK_AREA.y + 40], [INK_AREA.x + 120, INK_AREA.y + 40]];
  await stroke(page, line);
  await tapBoardAction(page, "send");
  await expect.poll(async () => (await messages(peer)).length).toBe(3);
  const rainbow = (await messages(peer))[2];
  expect(decodeBitmap(rainbow.data, rainbow.w, rainbow.h)!.px.some(ink => ink >= INK_RAINBOW_FIRST)).toBe(true);
  await tapBoardAction(peer, "copy");
  await tapBoardAction(peer, "send");
  await expect.poll(async () => (await messages(page)).length).toBe(4);
  expect((await messages(page))[3]).toMatchObject({ data: rainbow.data, w: rainbow.w, h: rainbow.h });

  // Copied ink can still be erased with the ordinary drawing tool.
  await tapBoardAction(peer, "copy");
  await expect.poll(() => draft(peer)).not.toEqual([]);
  const eraser = center(TOOLS.find(tool => tool.id === "eraser")!.r);
  await tap(peer, eraser.x, eraser.y);
  await stroke(peer, line);
  await expect.poll(() => draft(peer)).toEqual([]);
});

test("a copy that cannot fit leaves the existing draft ready to send", async ({ page, newPeer }) => {
  const session = code();
  const peer = await newPeer();
  await bootIntoPictureChat(page, session, "Jo");
  await bootIntoPictureChat(peer, session, "Marguerite");
  await joinRoom(page);
  await joinRoom(peer);
  await collectMessages(peer);
  await collectMessages(page);

  await tapKey(page, "roman", "h");
  await tap(page, INK_AREA.x + COMPOSE_W - 0.25, INK_AREA.y + COMPOSE_H - 0.25);
  await expect.poll(() => draft(page)).toContain(COMPOSE_W * COMPOSE_H - 1);
  await tapBoardAction(page, "send");
  await expect.poll(async () => (await messages(peer)).length).toBe(1);

  await tapKey(peer, "roman", "k");
  const existing = await draft(peer);
  expect(existing.length).toBeGreaterThan(0);
  const cursor = await keyboardState(peer);
  await tapBoardAction(peer, "copy");
  await expect.poll(() => peer.evaluate(() => (window as any).__dualscreen.system.app.notice?.text)).toBe("Copy needs more room.");
  expect(await draft(peer)).toEqual(existing);
  expect(await keyboardState(peer)).toEqual(cursor);
  await tapBoardAction(peer, "send");
  await expect.poll(async () => (await messages(page)).length).toBe(2);
  const reply = (await messages(page))[1];
  const retained = createBitmap(COMPOSE_W, COMPOSE_LINE_H);
  for (const pixel of existing) retained.px[pixel] = INK_BLACK;
  expect(decodeBitmap(reply.data, reply.w, reply.h)).toEqual(retained);
});

test("moving focus, cancelling a Select pointer or using the DSi rocker preserves the draft", async ({ page }) => {
  const time = new Date(2026, 5, 1, 12);
  await page.clock.install({ time });
  await bootIntoPictureChat(page, code(), "A", 3, "", "dsi");
  await joinRoom(page);
  await collectMessages(page);
  await page.keyboard.type("earlier drawing");
  const previous = await draft(page);
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await messages(page)).length).toBe(1);
  await page.keyboard.type("keep this draft");
  const composed = await draft(page);
  expect(composed).not.toEqual(previous);

  // Keep both cancelled holds below the long-press threshold even on a slow runner.
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now()) + 1_000));
  const select = button(page, "Select");
  const held = () => page.evaluate(() => (window as any).__dualscreen.system.heldButtons.has("SELECT"));
  await select.focus();
  await page.keyboard.down("Space");
  await expect.poll(held).toBe(true);
  await page.keyboard.press("Tab");
  await expect(select).not.toBeFocused();
  await page.keyboard.up("Space");
  await expect.poll(held).toBe(false);
  expect(await draft(page)).toEqual(composed);

  await select.evaluate((target) => target.addEventListener("pointerdown", (event) => {
    target.dataset.selectPointer = String((event as PointerEvent).pointerId);
  }, { once: true }));
  const rect = (await select.boundingBox())!;
  await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
  await page.mouse.down();
  await expect.poll(held).toBe(true);
  await select.evaluate((target) => {
    const pointerId = Number(target.dataset.selectPointer);
    target.dispatchEvent(new PointerEvent("pointercancel", { bubbles: true, pointerId }));
  });
  await page.mouse.up();
  await expect.poll(held).toBe(false);
  expect(await draft(page)).toEqual(composed);

  await select.focus();
  await page.keyboard.down("Space");
  await expect.poll(held).toBe(true);
  expect(await page.evaluate(() => (window as any).__dualscreen.system.adjustBrightnessWithSelect(-1))).toBe(true);
  await page.clock.runFor(650);
  expect(await draft(page)).toEqual(composed);
  await page.keyboard.up("Space");
  await expect.poll(held).toBe(false);
  expect(await draft(page)).toEqual(composed);

  await press(page, "Select");
  expect(await draft(page)).toEqual(overlaid(composed, previous));
});

test("DS and DS Lite send birthday greetings based on the virtual date", async ({ page, newPeer }) => {
  const session = code();
  await page.clock.setFixedTime(new Date(2026, 5, 1, 12));
  await bootIntoPictureChat(page, session, "Reader");
  await joinRoom(page);
  await recordEvents(page);

  for (const [model, name] of [["phat", "DS"], ["lite", "Lite"]] as const) {
    const birthday = await newPeer();
    await birthday.clock.setFixedTime(new Date(2026, 0, 1, 12));
    await bootIntoPictureChat(birthday, session, name, 3, "", model);
    await joinRoom(birthday);
    await expect.poll(() => events(page)).toContainEqual(expect.objectContaining({
      t: "member_join", birthday: true, member: expect.objectContaining({ nickname: name }),
    }));
  }
});

test("the DualScreen pen toggles rainbow ink even when returning from the eraser", async ({ page }) => {
  await bootIntoPictureChat(page, code(), "A", 3, "", "phat");
  await joinRoom(page);
  const at = (x: number, y: number) => [INK_AREA.x + x, INK_AREA.y + y] as [number, number];
  const strokeColors = (y: number) => page.evaluate((y) => {
    const { w, px } = (window as any).__dualscreen.system.app.composer.bitmap;
    const colors = new Set<number>();
    // Browser pointer coordinates round at fractional CSS scale. Sample the stroke interior.
    for (let row = y - 2; row <= y + 2; row++) {
      for (let x = 104; x <= 116; x++) {
        const ink = px[row * w + x];
        if (ink) colors.add(ink);
      }
    }
    return [...colors];
  }, y);
  const tool = async (id: string) => {
    const { x, y } = center(TOOLS.find((t) => t.id === id)!.r);
    await tap(page, x, y);
  };
  await stroke(page, [at(100, 30), at(120, 30)]);
  await expect.poll(() => strokeColors(30)).toEqual([INK_BLACK]);
  await tool("eraser");
  await tool("pen");
  await stroke(page, [at(100, 45), at(120, 45)]);
  await expect.poll(async () => {
    const colors = await strokeColors(45);
    return colors.length > 0 && colors.every((ink) => ink >= INK_RAINBOW_FIRST);
  }).toBe(true);
  await tool("pen");
  await stroke(page, [at(100, 60), at(120, 60)]);
  await expect.poll(() => strokeColors(60)).toEqual([INK_BLACK]);
});

test("rooms E–H can be reached using the touch screen and D-pad", async ({ page }) => {
  await bootIntoPictureChat(page, code(), "A");
  await tap(page, 186, 13);
  await tap(page, 120, center(roomRect(3)).y);
  await expect.poll(() => netState(page, "net.room")).toBe(7);
  await tap(page, center(CHAT_EXIT).x, center(CHAT_EXIT).y);
  await expect.poll(() => netState(page, "net.room")).toBeNull();
  await press(page, "Down");
  await press(page, "A");
  await expect.poll(() => netState(page, "net.room")).toBe(0);
});
