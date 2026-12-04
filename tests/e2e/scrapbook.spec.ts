import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { INK_AREA, SEND, TOOLS, roomRect } from "../../client/src/apps/pictochat/layout";
import { bootIntoPictoChat, center, collectMessages, messages, stroke, tap } from "./helpers";

const ROOM_A = center(roomRect(0));
const SEND_POINT = center(SEND);
const SCROLL_UP = center(TOOLS.find(({ id }) => id === "up")!.r);

const firstDrawing: [number, number][] = [
  [INK_AREA.x + 60, INK_AREA.y + 17],
  [INK_AREA.x + 100, INK_AREA.y + 27],
  [INK_AREA.x + 160, INK_AREA.y + 17],
];

test("the local scrapbook saves drafts and selected messages, and exports the same PNG offline", async ({ context, page }) => {
  const outboundDrawings: string[] = [];
  const requests: string[] = [];
  page.on("request", (request) => { if (/^https?:/.test(request.url())) requests.push(request.url()); });
  page.on("websocket", (socket) => socket.on("framesent", ({ payload }) => {
    if (typeof payload === "string" && JSON.parse(payload).t === "send") outboundDrawings.push(payload);
  }));
  await bootIntoPictoChat(page, `SCRAP${Date.now().toString(36).toUpperCase()}`, "Artist", 7);
  await tap(page, ROOM_A.x, ROOM_A.y);
  await expect.poll(() => page.evaluate(() => (window as any).__pictochat.getNet().room)).toBe(0);
  await collectMessages(page);
  await stroke(page, firstDrawing);
  expect(requests.some((url) => url.includes("ScrapbookPanel-"))).toBe(false);

  const scrapbook = page.getByRole("button", { name: "Scrapbook", exact: true });
  const panel = page.getByRole("dialog", { name: "Scrapbook" });
  await scrapbook.click();
  await expect(panel.getByText("No saved drawings yet.")).toBeVisible();
  await panel.getByRole("button", { name: "Save draft" }).click();
  await expect(panel.getByRole("status")).toHaveText("Drawing saved on this device.");
  expect(outboundDrawings).toHaveLength(0);
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(scrapbook).toBeFocused();

  await tap(page, SEND_POINT.x, SEND_POINT.y);
  await expect.poll(async () => (await messages(page)).length).toBe(1);
  await stroke(page, firstDrawing.map(([x, y]) => [x + 18, y + 2]));
  await tap(page, SEND_POINT.x, SEND_POINT.y);
  await expect.poll(async () => (await messages(page)).length).toBe(2);
  await tap(page, SCROLL_UP.x, SCROLL_UP.y);
  await scrapbook.click();
  await panel.getByRole("button", { name: "Save selected message" }).click();
  await expect(panel.getByRole("img")).toHaveCount(2);
  expect(outboundDrawings).toHaveLength(2);

  // Compare the pixel interior of the older, selected log card on the LCD with the stored PNG.
  const matchesLcd = () => panel.getByRole("img", { name: "Saved drawing 2", exact: true }).evaluate(async (img: HTMLImageElement) => {
    await img.decode();
    const width = img.naturalWidth;
    const height = img.naturalHeight;
    const top = (window as any).__pictochat.system.screens.top.ctx as CanvasRenderingContext2D;
    const lcd = top.getImageData(25, 191 - height, width - 2, height - 2).data;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(img, 0, 0);
    const png = ctx.getImageData(1, 1, width - 2, height - 2).data;
    return png.every((value, index) => value === lcd[index]);
  });
  await expect.poll(matchesLcd).toBe(true);

  await page.reload(); // The console is off and no room or transcript is open.
  await scrapbook.click();
  await expect(panel.getByRole("img")).toHaveCount(2);
  const pngSrc = await panel.getByRole("img", { name: "Saved drawing 2", exact: true }).getAttribute("src");
  expect(pngSrc).toMatch(/^blob:/);
  const storedPng = await page.evaluate(async () => {
    const bytes = await new Promise<ArrayBuffer>((resolve, reject) => {
      const open = indexedDB.open("pictochat-scrapbook", 1);
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const read = open.result.transaction("drawings").objectStore("drawings").get(2);
        read.onerror = () => reject(read.error);
        read.onsuccess = () => { open.result.close(); resolve(read.result.bytes); };
      };
    });
    return Array.from(new Uint8Array(bytes));
  });

  await context.setOffline(true);
  const requestCount = requests.length;
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    panel.getByRole("link", { name: "Download drawing 2 as PNG" }).click(),
  ]);
  expect(download.suggestedFilename()).toBe("pictochat-drawing-2.png");
  const downloadedPng = await readFile((await download.path())!);
  expect(downloadedPng.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  expect(downloadedPng).toEqual(Buffer.from(storedPng));

  page.once("dialog", (confirmation) => confirmation.accept());
  await panel.getByRole("button", { name: "Delete drawing 2" }).click();
  await expect(panel.getByRole("img")).toHaveCount(1);
  await panel.getByRole("button", { name: "Close" }).click();
  await scrapbook.click();
  await expect(panel.getByRole("img")).toHaveCount(1);
  expect(requests.slice(requestCount)).toEqual([]);
});
