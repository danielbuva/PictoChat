import { expect, test, type Page } from "@playwright/test";
import { syntheticNds } from "./fixtures";

/** Boot to the system menu in flat view (deterministic, no WebGL needed). */
async function bootToMenu(page: Page, view: "flat" | "3d" = "flat") {
  await page.addInitScript((view) => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem("pictochat:v1", JSON.stringify({ state: { profile: { nickname: "Tester", color: 4, message: "", birthMonth: 1, birthDay: 1, configured: true }, view }, version: 4 }));
  }, view);
  await page.goto("/?s=LIBTEST");
  await page.waitForFunction(() => (window as any).__pictochat);
  await page.evaluate(() => { const s = (window as any).__pictochat.system; if (s.power === "off") s.powerOn(); s.launch("menu"); });
}

const SECRET_TITLE = "ZZSECRETGAME";

test("importing a game creates a card locally and never sends it over the network", async ({ page }) => {
  const outbound: string[] = [];
  page.on("request", (r) => outbound.push(`${r.method()} ${r.url()} ${r.postData() ?? ""}`));
  page.on("websocket", (ws) => ws.on("framesent", (f) => outbound.push(String(f.payload))));
  await bootToMenu(page);

  await page.getByTestId("games-chip").click();
  await page.getByTestId("games-file").setInputFiles({ name: "my-private-file.nds", mimeType: "application/octet-stream", buffer: syntheticNds(SECRET_TITLE) });
  await expect(page.getByTestId("games-card")).toHaveCount(1);
  await expect(page.getByTestId("games-card")).toContainText(SECRET_TITLE);

  // Insert via the accessible path; the DS menu now shows the card.
  await page.getByTestId("games-insert").click();
  await expect.poll(() => page.evaluate(() => (window as any).__pictochat.system.cartridge?.label)).toBe(SECRET_TITLE);

  // Refresh: the card is still physically in the slot (but nothing auto-starts).
  await page.reload();
  await page.waitForFunction(() => (window as any).__pictochat);
  await page.getByTestId("games-chip").click();
  await expect(page.getByTestId("games-card")).toHaveCount(1);
  await expect.poll(() => page.evaluate(() => (window as any).__pictochat.system.cartridge?.label)).toBe(SECRET_TITLE);

  // Rename updates the card in the slot too.
  await page.locator(".games-label").click();
  await page.locator(".games-label-input").fill("Renamed card");
  await page.locator(".games-label-input").press("Enter");
  await expect.poll(() => page.evaluate(() => (window as any).__pictochat.system.cartridge?.label)).toBe("Renamed card");

  // Eject empties the slot.
  await page.getByTestId("games-eject").click();
  await expect.poll(() => page.evaluate(() => (window as any).__pictochat.system.cartridge)).toBeNull();

  // Nothing about the library ever left the page.
  for (const line of outbound) {
    expect(line).not.toContain(SECRET_TITLE);
    expect(line).not.toContain("my-private-file");
    expect(line).not.toContain("Renamed card");
  }
});

test("malformed files are rejected with a message and create no card", async ({ page }) => {
  await bootToMenu(page);
  await page.getByTestId("games-chip").click();
  const bad = syntheticNds("BADCRC");
  bad.writeUInt16LE(bad.readUInt16LE(0x15e) ^ 0xffff, 0x15e);
  await page.getByTestId("games-file").setInputFiles([
    { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") },
    { name: "bad.nds", mimeType: "application/octet-stream", buffer: bad },
  ]);
  await expect(page.locator(".games-notice")).toContainText("Couldn't import");
  await expect(page.getByTestId("games-card")).toHaveCount(0);
});

test("importing the same file twice shares one game and its save", async ({ page }) => {
  await bootToMenu(page);
  await page.getByTestId("games-chip").click();
  const rom = syntheticNds("TWICE", "ZTW1", 256 * 1024, 7);
  await page.getByTestId("games-file").setInputFiles({ name: "a.nds", mimeType: "application/octet-stream", buffer: rom });
  await expect(page.getByTestId("games-card")).toHaveCount(1);
  await page.getByTestId("games-file").setInputFiles({ name: "b.nds", mimeType: "application/octet-stream", buffer: rom });
  await expect(page.getByTestId("games-card")).toHaveCount(2);
  const ids: string[] = await page.evaluate(() => (window as any).__pictochat.library.getState().cartridges.map((c: any) => c.gameId));
  expect(ids).toHaveLength(2);
  expect(new Set(ids).size).toBe(1);
});

test("in 3D, a second insert while a card is still moving doesn't take the slot from it", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "The Chromium project enables software WebGL in CI");
  test.setTimeout(120_000); // software GL in CI
  await bootToMenu(page, "3d");
  await expect(page.locator(".stage canvas")).toBeVisible({ timeout: 60_000 });
  await page.getByTestId("games-chip").click();
  await page.getByTestId("games-file").setInputFiles([
    { name: "a.nds", mimeType: "application/octet-stream", buffer: syntheticNds("FIRSTCARD", "ZFC1", 256 * 1024, 1) },
    { name: "b.nds", mimeType: "application/octet-stream", buffer: syntheticNds("SECONDCARD", "ZSC1", 256 * 1024, 2) },
  ]);
  await expect(page.getByTestId("games-card")).toHaveCount(2, { timeout: 60_000 });
  const cards: { id: string; label: string }[] = await page.evaluate(() =>
    (window as any).__pictochat.library.getState().cartridges.map((c: any) => ({ id: c.id, label: c.label })));
  const inserts = page.getByTestId("games-insert");
  await inserts.nth(0).click();
  await inserts.nth(1).click(); // while the first is still aligning or sliding in
  await expect(page.locator(".games-notice")).toContainText("Wait for the card", { timeout: 15_000 });
  // The slot ends up with the card the console shows: the first one.
  await expect.poll(() => page.evaluate(() => (window as any).__pictochat.library.getState().insertedId), { timeout: 60_000 }).toBe(cards[0].id);
  await expect.poll(() => page.evaluate(() => (window as any).__pictochat.system.cartridge?.cartridgeId)).toBe(cards[0].id);

  // Replacing the seated card runs the full eject, return, and insertion sequence.
  await inserts.click();
  await expect.poll(() => page.evaluate(() => (window as any).__pictochat.library.getState().insertedId), { timeout: 60_000 }).toBe(cards[1].id);
  await expect.poll(() => page.evaluate(() => (window as any).__pictochat.system.cartridge?.cartridgeId)).toBe(cards[1].id);
});
