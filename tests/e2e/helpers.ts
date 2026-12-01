import type { Page } from "@playwright/test";

/** Boot the console (flat view for deterministic input) and open PictoChat. */
export async function bootIntoPictoChat(page: Page, session: string, nickname: string, color = 3) {
  await page.addInitScript(
    ([nickname, color]) => {
      localStorage.setItem(
        "pictochat:v1",
        JSON.stringify({
          state: {
            profile: { nickname, color, message: "", birthMonth: 1, birthDay: 1, configured: true },
            hardware: { model: "lite", shell: "polar-white", buttons: "default", stylus: "default", charm: null, strap: null },
            view: "flat",
          },
          version: 1,
        }),
      );
    },
    [nickname, color] as const,
  );
  await page.goto(`/?s=${session}`);
  await page.waitForFunction(() => (window as any).__pictochat);
  await page.evaluate(() => {
    const { system } = (window as any).__pictochat;
    system.powerOn();
    system.launch("pictochat");
  });
  await page.waitForFunction(() => (window as any).__pictochat.getNet().status === "online");
}

/** Tap the bottom screen at logical pixel coordinates through the real DOM canvas. */
export async function tap(page: Page, x: number, y: number) {
  const box = (await page.getByTestId("flat-bottom").boundingBox())!;
  const px = box.x + (x / 256) * box.width;
  const py = box.y + (y / 192) * box.height;
  await page.mouse.move(px, py);
  await page.mouse.down();
  await page.mouse.up();
}

/** Draw a polyline on the bottom screen with real pointer events. */
export async function stroke(page: Page, pts: [number, number][]) {
  const box = (await page.getByTestId("flat-bottom").boundingBox())!;
  const map = ([x, y]: [number, number]) => [box.x + (x / 256) * box.width, box.y + (y / 192) * box.height] as const;
  const [sx, sy] = map(pts[0]);
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  for (const p of pts.slice(1)) {
    const [x, y] = map(p);
    await page.mouse.move(x, y, { steps: 6 });
  }
  await page.mouse.up();
}

export function collectMessages(page: Page) {
  return page.evaluate(() => {
    const w = window as any;
    if (!w.__msgs) {
      w.__msgs = [];
      w.__pictochat.getNet().on((e: any) => e.t === "message" && w.__msgs.push(e.msg));
    }
  });
}

export function messages(page: Page): Promise<any[]> {
  return page.evaluate(() => (window as any).__msgs ?? []);
}
