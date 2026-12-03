import { expect, test, type Page } from "@playwright/test";
import { INK_AREA, SEND, roomRect } from "../../client/src/apps/pictochat/layout";
import { center, collectMessages, messages, stroke, tap } from "./helpers";

function consoleState(page: Page) {
  return page.evaluate(() => {
    const system = (window as any).__pictochat?.system;
    return system && { app: system.activeAppId, wantsText: system.wantsText, transitioning: system.transitioning };
  });
}

test("an unconfigured visitor powers on, sets a nickname and sends a drawing without an account", async ({ page }, testInfo) => {
  const websocketPaths: string[] = [];
  page.on("websocket", (socket) => websocketPaths.push(new URL(socket.url()).pathname));
  const start = performance.now();
  await page.goto("/");
  await page.getByRole("button", { name: "Flat view" }).click();
  const power = page.getByTestId("power-on");
  await expect(power).toBeVisible();
  const powerControlMs = performance.now() - start;
  await power.click();

  await expect.poll(() => consoleState(page)).toMatchObject({ app: "boot" });
  await expect.poll(async () => {
    // The warning accepts a real touch after the start-up chime and fade.
    const state = await consoleState(page);
    if (state?.app === "boot") await tap(page, 128, 96);
    return consoleState(page);
  }, { timeout: 15_000, intervals: [250, 500] }).toMatchObject({ app: "setup", transitioning: false });

  const acceptSetupStep = () => tap(page, 215, 177);
  await acceptSetupStep(); // favourite colour
  await acceptSetupStep(); // birthday
  await expect.poll(() => consoleState(page)).toMatchObject({ app: "setup", wantsText: true });
  await page.keyboard.type("Guest");
  await acceptSetupStep(); // nickname
  await acceptSetupStep(); // optional personal message
  await expect.poll(() => consoleState(page)).toMatchObject({ app: "menu", transitioning: false });
  expect(websocketPaths).toEqual([]);

  await tap(page, 72, 88); // PictoChat tile in the DS Lite menu
  await expect.poll(() => consoleState(page)).toMatchObject({ app: "pictochat", transitioning: false });
  const room = center(roomRect(0));
  await tap(page, room.x, room.y);
  await expect(page.getByTestId("people-chip")).toHaveText("Room A · 1/16");
  const joinedRoomMs = performance.now() - start;
  await collectMessages(page);
  await stroke(page, [[INK_AREA.x + 24, INK_AREA.y + 24], [INK_AREA.x + 55, INK_AREA.y + 45]]);
  const send = center(SEND);
  await tap(page, send.x, send.y);
  await expect.poll(() => messages(page)).toMatchObject([{ from: { nickname: "Guest" } }]);
  expect(websocketPaths).toEqual(["/ws"]);

  await testInfo.attach("first-session-timing", {
    contentType: "application/json",
    body: JSON.stringify({ powerControlMs, joinedRoomMs, drawingEchoMs: performance.now() - start }),
  });
});
