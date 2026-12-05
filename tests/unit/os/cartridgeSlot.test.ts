import { describe, expect, it, vi } from "vitest";

// System depends on DOM canvases via Screen; provide a minimal canvas stub.
vi.stubGlobal("document", {
  createElement: () => ({ width: 0, height: 0, dataset: {}, getContext: () => ({ fillRect() {}, imageSmoothingEnabled: false }) }),
});

const { System } = await import("../../../client/src/os/System");

const card = { cartridgeId: "c1", gameId: "g1", label: "Test" };

describe("DS card slot", () => {
  it("accepts a card while off or on, and rejects a second card", () => {
    const s = new System();
    s.insertCartridge(card);
    expect(s.cartridge).toEqual(card);
    s.insertCartridge(card); // same card: no-op
    expect(() => s.insertCartridge({ ...card, cartridgeId: "c2" })).toThrow();
  });

  it("flushes the running game's save before showing the card error", async () => {
    const s = new System();
    const order: string[] = [];
    s.register("game", () => ({
      id: "game",
      start() {},
      stop() { order.push("stop"); },
      frame: () => false,
      touch() {},
      button() {},
      async cartridgeRemoved() { order.push("flush"); },
    }) as any);
    s.register("card-error", () => ({ id: "card-error", start() { order.push("error"); }, stop() {}, frame: () => false, touch() {}, button() {} }) as any);
    s.insertCartridge(card);
    s.powerOn("game");
    await s.ejectCartridge();
    expect(s.cartridge).toBeNull();
    expect(order).toEqual(["flush", "stop", "error"]);
  });

  it.each([false, true])("ignores a completed ejection after power-off (reboot: %s)", async (reboot) => {
    const s = new System();
    let finishFlush!: () => void;
    const flushing = new Promise<void>((resolve) => { finishFlush = resolve; });
    const game = { id: "game", start() {}, stop() {}, frame: () => false, touch() {}, button() {} };
    s.register("game", () => ({ ...game, cartridgeRemoved: () => flushing }));
    s.register("boot", () => ({ ...game, id: "boot" }));
    s.register("card-error", () => ({ ...game, id: "card-error" }));
    s.insertCartridge(card);
    s.powerOn("game");
    const ejected = s.ejectCartridge();

    s.powerOffNow();
    if (reboot) s.powerOn();
    finishFlush();
    await ejected;
    expect(s.activeAppId).toBe(reboot ? "boot" : null);
  });

  it("ejecting from the menu just empties the slot", async () => {
    const s = new System();
    let errors = 0;
    s.register("menu", () => ({ id: "menu", start() {}, stop() {}, frame: () => false, touch() {}, button() {} }) as any);
    s.register("card-error", () => ({ id: "card-error", start() { errors++; }, stop() {}, frame: () => false, touch() {}, button() {} }) as any);
    s.insertCartridge(card);
    s.launch("menu");
    await s.ejectCartridge();
    expect(s.cartridge).toBeNull();
    expect(errors).toBe(0);
  });
});

it("holds cartridge SELECT through DSi brightness changes until the last input owner releases it", () => {
  const s = new System();
  const game = { id: "game", start() {}, stop() {}, frame: () => false, touch() {}, button: vi.fn() };
  const chat = { ...game, id: "picturechat", button: vi.fn() };
  s.register("game", () => game);
  s.register("picturechat", () => chat);
  s.setDisplayedModel("dsi");
  s.powerOn("game");
  const keyboard = Symbol("keyboard");
  const controller = Symbol("controller");
  s.button("SELECT", true, keyboard);
  s.button("SELECT", true, controller);
  expect(s.adjustBrightnessWithSelect(1)).toBe(true);
  s.button("SELECT", false, keyboard);
  expect(s.heldButtons.has("SELECT")).toBe(true);
  expect(game.button.mock.calls).toEqual([["SELECT", true, undefined]]);
  s.button("SELECT", false, controller);
  expect(game.button.mock.calls.at(-1)).toEqual(["SELECT", false, undefined]);

  s.launch("picturechat");
  s.button("SELECT", true, controller);
  expect(s.adjustBrightnessWithSelect(1)).toBe(true);
  expect(chat.button.mock.calls.at(-1)).toEqual(["SELECT", false, true]);
  s.launch("game");
  s.button("SELECT", false, controller);
  expect(game.button.mock.calls).toEqual([
    ["SELECT", true, undefined], ["SELECT", false, undefined], ["SELECT", false, undefined],
  ]);
});
