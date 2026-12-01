import { expect, test } from "@playwright/test";
import { bootIntoPictoChat, collectMessages, messages, oneLinePayload } from "./helpers";

test("muting a member from the people panel hides their new messages on that device only", async ({ browser }) => {
  const session = "SAFE" + Math.random().toString(36).slice(2, 8).toUpperCase();
  const alice = await (await browser.newContext()).newPage();
  const bob = await (await browser.newContext()).newPage();
  const carol = await (await browser.newContext()).newPage();
  for (const [p, n, c] of [[alice, "Alice", 2], [bob, "Bob", 11], [carol, "Carol", 7]] as const) {
    await bootIntoPictoChat(p, session, n, c);
    await p.evaluate(() => (window as any).__pictochat.getNet().join(0));
    await collectMessages(p);
  }
  await expect.poll(() => bob.evaluate(() => (window as any).__pictochat.getNet().members.length)).toBe(3);

  // Bob opens the panel (outside the console) and mutes Alice.
  await bob.getByTestId("people-chip").click();
  const row = bob.getByRole("dialog", { name: "People in this room" }).locator("li", { hasText: "Alice" });
  await row.getByRole("button", { name: "Mute" }).click();
  await expect(row.getByRole("button", { name: "Unmute" })).toBeVisible();

  const payload = oneLinePayload();
  await alice.evaluate((d) => (window as any).__pictochat.getNet().send(228, 16, d), payload);
  await expect.poll(async () => (await messages(carol)).length).toBe(1);
  await expect.poll(async () => (await messages(alice)).length).toBe(1);
  // Give Bob ample time to (not) receive it.
  await bob.waitForTimeout(500);
  expect(await messages(bob)).toHaveLength(0);

  // Unmuting restores delivery of new messages.
  await row.getByRole("button", { name: "Unmute" }).click();
  await alice.evaluate((d) => (window as any).__pictochat.getNet().send(228, 16, d), payload);
  await expect.poll(async () => (await messages(bob)).length).toBe(1);
});

test("people panel is absent until PictoChat opens a room, and opens no connection by itself", async ({ page }) => {
  await page.goto("/?s=NOCONN1");
  await page.waitForFunction(() => (window as any).__pictochat);
  await page.waitForTimeout(500);
  await expect(page.getByTestId("people-chip")).toHaveCount(0);
  // No chat connection exists until PictoChat asks for one.
  expect(await page.evaluate(() => (window as any).__pictochat.currentNet())).toBeNull();
});
