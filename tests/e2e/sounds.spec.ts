import { expect, test, type Page } from "@playwright/test";
import { INK_AREA, SIDE_BTNS, TOOLS } from "../../client/src/apps/pictochat/layout";
import { bootIntoPictoChat, center, tap } from "./helpers";

const btn = (id: string) => center(SIDE_BTNS.find((b) => b.id === id)!.r);

async function recordSounds(page: Page) {
  await page.evaluate(() => {
    const w = window as any;
    w.__sounds = [];
    w.__pictochat.system.onSound((n: string) => w.__sounds.push(n));
  });
}
const sounds = (page: Page): Promise<string[]> => page.evaluate(() => (window as any).__sounds.slice());
const clearSounds = (page: Page) => page.evaluate(() => ((window as any).__sounds.length = 0));

/** One-line payload whose single inked pixel uses the given ink index. */
function payload(ink: number) {
  const px = new Uint8Array(228 * 16);
  px[5] = ink;
  const runs: number[] = [];
  for (let i = 0; i < px.length; ) {
    let r = 1;
    while (i + r < px.length && px[i + r] === px[i] && r < 255) r++;
    runs.push(r, px[i]);
    i += r;
  }
  return Buffer.from(runs).toString("base64");
}

test("PictoChat plays distinct sounds for entering, drawing, clear, copy, scroll and rainbow messages", async ({ browser }) => {
  const session = "SND" + Math.random().toString(36).slice(2, 8).toUpperCase();
  const ami = await (await browser.newContext()).newPage();
  const bob = await (await browser.newContext()).newPage();
  await bootIntoPictoChat(ami, session, "Ami", 3);
  await bootIntoPictoChat(bob, session, "Bob", 11);
  await recordSounds(ami);

  await ami.evaluate(() => (window as any).__pictochat.getNet().join(0));
  await expect.poll(() => sounds(ami)).toContain("enter");

  await bob.evaluate(() => (window as any).__pictochat.getNet().join(0));
  await expect.poll(() => sounds(ami)).toContain("join");

  await clearSounds(ami);
  // A hand-speed stroke (~0.5 s), so the 45 ms scratch throttle lets sounds through.
  const box = (await ami.getByTestId("flat-bottom").boundingBox())!;
  const at = (x: number, y: number) => [box.x + ((INK_AREA.x + x) / 256) * box.width, box.y + ((INK_AREA.y + y) / 192) * box.height] as const;
  await ami.mouse.move(...at(20, 20));
  await ami.mouse.down();
  for (let i = 1; i <= 25; i++) {
    await ami.mouse.move(...at(20 + i * 7, 20 + (i % 2) * 30));
    await ami.waitForTimeout(20);
  }
  await ami.mouse.up();
  const drawn = await sounds(ami);
  expect(drawn[0]).toBe("pen");
  expect(drawn.filter((s) => s === "scribble").length).toBeGreaterThan(0);

  await clearSounds(ami);
  const clear = btn("clear");
  await tap(ami, clear.x, clear.y);
  await expect.poll(() => sounds(ami)).toContain("clear");

  // Plain ink → normal receive; rainbow ink → the rainbow sound.
  await clearSounds(ami);
  await bob.evaluate((d) => (window as any).__pictochat.getNet().send(228, 16, d), payload(1));
  await expect.poll(() => sounds(ami)).toContain("receive");
  await bob.waitForTimeout(300);
  await bob.evaluate((d) => (window as any).__pictochat.getNet().send(228, 16, d), payload(2));
  await expect.poll(() => sounds(ami)).toContain("receiveRainbow");

  await clearSounds(ami);
  const up = center(TOOLS.find((t) => t.id === "up")!.r);
  await tap(ami, up.x, up.y);
  await expect.poll(() => sounds(ami)).toContain("scroll");

  await clearSounds(ami);
  const copy = btn("copy");
  await tap(ami, copy.x, copy.y);
  await expect.poll(() => sounds(ami)).toContain("copy");
});
