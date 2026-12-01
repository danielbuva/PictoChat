import { expect, test, type Page } from "@playwright/test";
import { syntheticNds } from "./fixtures";

/** Boot to the system menu in flat view (deterministic, no WebGL needed). */
async function bootToMenu(page: Page) {
  await page.addInitScript(() => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem("pictochat:v1", JSON.stringify({ state: { profile: { nickname: "Tester", color: 4, message: "", birthMonth: 1, birthDay: 1, configured: true }, view: "flat" }, version: 4 }));
  });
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
