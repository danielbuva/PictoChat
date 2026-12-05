import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { System as ConsoleSystem } from "../../../client/src/os/System";
import type { App, AppContext } from "../../../client/src/os/types";

// A uniform image lets us check compositing and restoration without a GPU.
class Surface {
  dataset = {};
  pixel = 0;
  ctx = {
    canvas: this,
    globalAlpha: 1,
    fillStyle: "#000",
    save() {},
    restore() { this.globalAlpha = 1; },
    drawImage: (source: Surface) => { this.pixel = source.pixel; },
    fillRect: () => {
      const { fillStyle, globalAlpha } = this.ctx;
      const gray = Number.parseInt(fillStyle[1] + fillStyle[1], 16);
      this.pixel = Math.round(gray * globalAlpha + this.pixel * (1 - globalAlpha));
    },
  };
  getContext() { return this.ctx; }
}

let System: typeof ConsoleSystem;
const motion = { matches: false };
beforeAll(async () => {
  vi.stubGlobal("document", { createElement: () => new Surface() });
  vi.stubGlobal("matchMedia", () => motion);
  ({ System } = await import("../../../client/src/os/System"));
});
afterAll(() => vi.unstubAllGlobals());

function app(id: string, color: string) {
  let context: AppContext;
  let dirty = true;
  return {
    id,
    start: (ctx: AppContext) => { context = ctx; },
    frame: () => {
      if (!dirty) return false;
      dirty = false;
      context.screens.top.clear(color);
      context.screens.bottom.clear(color);
      return true;
    },
    stop: vi.fn(),
    touch() {},
    button() {},
  } satisfies App;
}

function fixture() {
  const system = new System();
  const menu = app("menu", "#888");
  const settings = app("settings", "#bbb");
  system.register("menu", () => menu);
  system.register("settings", () => settings);
  system.powerOn("menu");
  let elapsed = 0;
  const tick = (ms: number) => {
    elapsed += ms;
    system.frame(ms / 1000, elapsed);
  };
  const lcds = () => [system.screens.top, system.screens.bottom].map(({ canvas }) => (canvas as unknown as Surface).pixel);
  tick(0);
  return { system, menu, settings, tick, lcds };
}

it("reverses a partial shutdown in place and completes a second shutdown on both LCDs", () => {
  const { system, menu, tick, lcds } = fixture();
  const cue = vi.fn();
  system.onSound(cue);
  system.powerOff();
  system.powerOff();
  tick(140);
  const [dimmed] = lcds();
  expect(dimmed).toBeGreaterThan(0);
  expect(dimmed).toBeLessThan(136);
  expect(lcds()).toEqual([dimmed, dimmed]);
  expect(cue.mock.calls).toEqual([["powerOff"]]);

  system.togglePower();
  tick(0);
  expect(lcds()).toEqual([dimmed, dimmed]);
  tick(140);
  expect(lcds()).toEqual([136, 136]);
  expect(system.activeApp).toBe(menu);
  expect(menu.stop).not.toHaveBeenCalled();

  system.powerOff();
  tick(310);
  expect(system.power).toBe("on");
  tick(30);
  expect(system.power).toBe("off");
  expect(menu.stop).toHaveBeenCalledTimes(1);
  expect(lcds()).toEqual([0, 0]);
});

it("commits a handoff at full white and restores the incoming frame on both LCDs", () => {
  const { system, tick, lcds } = fixture();
  system.transition("settings");
  tick(40);
  expect(system.activeAppId).toBe("menu");
  expect(lcds()[0]).toBeLessThan(255);
  tick(60);
  expect(system.activeAppId).toBe("settings");
  expect(lcds()).toEqual([255, 255]);
  tick(160);
  expect(system.transitioning).toBe(false);
  expect(lcds()).toEqual([187, 187]);
});

it("restores a clean static frame after wake and skips handoffs with reduced motion", () => {
  const { system, settings, tick, lcds } = fixture();
  system.setLid(false);
  expect(system.backlight).toBe(0);
  system.setLid(true);
  expect(lcds()).toEqual([0, 0]);
  tick(140);
  expect(lcds()).toEqual([136, 136]);

  motion.matches = true;
  try {
    system.transition("settings");
    expect(system.activeApp).toBe(settings);
    expect(system.transitioning).toBe(false);
    system.powerOff();
    expect(system.power).toBe("off");
    expect(lcds()).toEqual([0, 0]);
  } finally {
    motion.matches = false;
  }
});
