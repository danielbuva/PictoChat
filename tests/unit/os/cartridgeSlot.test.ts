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
    s.launch("game");
    await s.ejectCartridge();
    expect(s.cartridge).toBeNull();
    expect(order).toEqual(["flush", "stop", "error"]);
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
