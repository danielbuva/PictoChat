import { expect } from "@playwright/test";
import { test } from "./peers";
import { INK_AREA, MEMBER_CHIPS, PROFILE_CLOSE, SEND, TOOLS, roomRect } from "../../client/src/apps/pictochat/layout";
import { bootIntoPictoChat, center, collectMessages, messages, netState, stroke, tap } from "./helpers";

const ROOM_A = center(roomRect(0));
const SEND_POINT = center(SEND);
const CLOSE_PROFILE = center(PROFILE_CLOSE);

test("an open chat honors live reduced-motion changes on arrival and history navigation", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await bootIntoPictoChat(page, "MOTION" + Math.random().toString(36).slice(2, 8), "Artist");
  await tap(page, ROOM_A.x, ROOM_A.y);
  await expect.poll(() => netState(page, "net.room")).toBe(0);
  await collectMessages(page);
  const history = () => page.evaluate(() => {
    const { animY, scroll } = (window as any).__pictochat.system.app;
    return { offset: animY, scroll };
  });
  const scrollHistory = async (direction: "up" | "down") => {
    const point = center(TOOLS.find(({ id }) => id === direction)!.r);
    await tap(page, point.x, point.y);
  };

  await expect.poll(history).toEqual({ offset: 0, scroll: 0 });
  await page.evaluate(() => {
    const debug = (window as any).__pictochat;
    const offsets: number[] = [];
    debug.motionOffsets = offsets;
    debug.system.screens.top.onPresent(() => offsets.push(debug.system.app.animY));
  });
  const presentedOffsets = (): Promise<number[]> => page.evaluate(() => (window as any).__pictochat.motionOffsets);
  await stroke(page, [[INK_AREA.x + 120, INK_AREA.y + 3], [INK_AREA.x + 150, INK_AREA.y + 76]]);
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await messages(page)).length).toBe(1);
  // Wait for the LCD to show a slide before a preference change can interrupt it.
  await expect.poll(async () => (await presentedOffsets()).at(-1) ?? 0).toBeGreaterThan(32);

  await page.emulateMedia({ reducedMotion: "reduce" });
  // A normal slide moves one pixel per frame. A larger jump to zero proves it was interrupted.
  await expect.poll(async () => (await presentedOffsets()).some((offset, index, offsets) => offset === 0 && offsets[index - 1] > 4)).toBe(true);
  expect(await history()).toEqual({ offset: 0, scroll: 0 });
  await page.keyboard.type("Second drawing");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await messages(page)).length).toBe(2);
  expect(await history()).toEqual({ offset: 0, scroll: 0 });
  await scrollHistory("up");
  expect(await history()).toEqual({ offset: 0, scroll: 1 });

  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect.poll(() => page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches)).toBe(false);
  await scrollHistory("down");
  const resumed = await history();
  expect(resumed.scroll).toBe(0);
  expect(resumed.offset).toBeGreaterThan(0);
  expect(await netState(page, "net.room")).toBe(0);
});

test("tapping a member displays their personal message on the top screen", async ({ page, newPeer }) => {
  const session = "PROFILE" + Math.random().toString(36).slice(2, 8).toUpperCase();
  const guest = await newPeer();
  await bootIntoPictoChat(page, session, "A");
  await tap(page, ROOM_A.x, ROOM_A.y);
  await expect.poll(() => netState(page, "net.room")).toBe(0);
  await bootIntoPictoChat(guest, session, "B", 2, "Hello from B!");
  await tap(guest, ROOM_A.x, ROOM_A.y);
  await expect.poll(() => netState(page, "net.members[1]?.message")).toBe("Hello from B!");

  const messagePixel = () => page.evaluate(() => {
    const { top } = (window as any).__pictochat.system.screens;
    return Array.from(top.ctx.getImageData(30, 89, 1, 1).data);
  });
  const before = await messagePixel();
  await tap(page, MEMBER_CHIPS.x + 20, center(MEMBER_CHIPS).y); // second chip for the one-letter names A and B
  await expect.poll(messagePixel).toEqual([40, 48, 56, 255]); // first ink pixel of "H"
  await tap(page, CLOSE_PROFILE.x, CLOSE_PROFILE.y);
  await expect.poll(messagePixel).toEqual(before);
});

test("two independent browsers exchange a drawing in the same room", async ({ page: alice, newPeer }) => {
  const session = "E2E" + Math.random().toString(36).slice(2, 8).toUpperCase();
  const bob = await newPeer();
  // The pixel comparison checks the settled LCD in both browser contexts.
  await Promise.all([alice, bob].map((page) => page.emulateMedia({ reducedMotion: "reduce" })));
  await bootIntoPictoChat(alice, session, "Alice", 2);
  await bootIntoPictoChat(bob, session, "Bob", 11);

  await tap(alice, ROOM_A.x, ROOM_A.y);
  await expect.poll(() => alice.evaluate(() => (window as any).__pictochat.getNet().room)).toBe(0);
  await expect.poll(() => bob.evaluate(() => (window as any).__pictochat.getNet().counts[0])).toBe(1);

  await tap(bob, ROOM_A.x, ROOM_A.y);
  await expect.poll(() => alice.evaluate(() => (window as any).__pictochat.getNet().members.length)).toBe(2);

  await collectMessages(alice);
  await collectMessages(bob);

  // Alice draws a zig-zag in the composition box and presses SEND.
  await stroke(alice, [
    [INK_AREA.x + 55, INK_AREA.y + 17],
    [INK_AREA.x + 95, INK_AREA.y + 57],
    [INK_AREA.x + 135, INK_AREA.y + 17],
    [INK_AREA.x + 175, INK_AREA.y + 57],
  ]);
  await tap(alice, SEND_POINT.x, SEND_POINT.y);

  await expect.poll(async () => (await messages(bob)).length).toBe(1);
  // The sender's own copy is the server echo; it can land a few ms after Bob's.
  await expect.poll(async () => (await messages(alice)).length).toBe(1);
  const [got] = await messages(bob);
  const [echo] = await messages(alice);
  expect(got.from.nickname).toBe("Alice");
  expect(got.data).toBe(echo.data); // byte-identical payload on both clients
  expect(got.h).toBeGreaterThanOrEqual(16);

  // Both clients render the received message identically on the top screen.
  const topHash = (p: typeof alice) =>
    p.evaluate(() => {
      const c: HTMLCanvasElement = (window as any).__pictochat.system.screens.top.canvas;
      const d = c.getContext("2d")!.getImageData(0, 0, 256, 192).data;
      let h = 0;
      for (let i = 0; i < d.length; i++) h = (h * 31 + d[i]) | 0;
      return h;
    });
  // Bob's log has an extra "Bob entered" notice vs Alice's, so compare just the message row.
  const msgPixels = (p: typeof alice) =>
    p.evaluate(() => {
      const c: HTMLCanvasElement = (window as any).__pictochat.system.screens.top.canvas;
      return Array.from(c.getContext("2d")!.getImageData(15, 150, 228, 40).data).join(",");
    });
  // Rendering happens on the next animation frame after delivery; wait for both to settle.
  await expect.poll(async () => (await msgPixels(alice)) === (await msgPixels(bob)), { timeout: 5000 }).toBe(true);
  void topHash;
});

test("simultaneous sends arrive in the same order for everyone", async ({ page, newPeer }) => {
  const session = "E2E" + Math.random().toString(36).slice(2, 8).toUpperCase();
  const pages = [page, await newPeer(), await newPeer()];
  await Promise.all(pages.map((p, i) => bootIntoPictoChat(p, session, "P" + i, i)));
  for (const p of pages) {
    await p.evaluate(() => (window as any).__pictochat.getNet().join(1));
    await collectMessages(p);
  }
  await expect.poll(() => pages[0].evaluate(() => (window as any).__pictochat.getNet().members.length)).toBe(3);
  await Promise.all(
    pages.map((p) =>
      p.evaluate(() => {
        const net = (window as any).__pictochat.getNet();
        // A one-line 228×16 message with a single ink pixel run.
        // RLE: (255,0)… build via the app path would be slower; payload validity is what matters here.
        const px = new Uint8Array(228 * 16);
        px[5] = 1;
        const runs: number[] = [];
        let i = 0;
        while (i < px.length) {
          let r = 1;
          while (i + r < px.length && px[i + r] === px[i] && r < 255) r++;
          runs.push(r, px[i]);
          i += r;
        }
        net.send(228, 16, btoa(String.fromCharCode(...runs)));
      }),
    ),
  );
  let orders: string[][] = [];
  await expect.poll(async () => {
    orders = await Promise.all(pages.map(async (p) => (await messages(p)).map((m) => m.seq + ":" + m.from.nickname)));
    return orders.map((order) => order.length);
  }).toEqual([3, 3, 3]);
  expect(orders[0]).toEqual(orders[1]);
  expect(orders[1]).toEqual(orders[2]);
});
