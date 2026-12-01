import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { System as ConsoleSystem } from "../../client/src/os/System";
import type { App } from "../../client/src/os/types";

let System: typeof ConsoleSystem;

beforeAll(async () => {
  vi.stubGlobal("document", { createElement: () => ({ dataset: {}, getContext: () => ({ fillRect() {} }) }) });
  ({ System } = await import("../../client/src/os/System"));
});

afterAll(() => vi.unstubAllGlobals());

it("presents a whole pointer batch immediately and carries the skipped tick's time forward", () => {
  const system = new System();
  const points: number[] = [];
  let rendered: number[] = [];
  const frame = vi.fn(() => {
    rendered = [...points];
    return true;
  });
  const touch: App["touch"] = (event) => points.push(event.x);
  system.register("test", () => ({ id: "test", start() {}, stop() {}, frame, touch, button() {} }));
  system.powerOn("test");
  system.frame(0, 100);

  const presents = vi.fn(() => [...rendered]);
  system.screens.bottom.onPresent(presents);
  system.touch({ phase: "down", x: 1, y: 1 });
  system.touch({ phase: "move", x: 2, y: 2 });
  system.touch({ phase: "move", x: 3, y: 3 });
  system.flushTouch();
  expect(presents.mock.results.map(({ value }) => value)).toEqual([[1, 2, 3]]);
  expect(frame).toHaveBeenLastCalledWith(0, 100);

  system.frame(0.01, 110);
  expect(frame).toHaveBeenCalledTimes(2);
  expect(presents).toHaveBeenCalledTimes(1);
  system.frame(0.01, 120);
  expect(frame).toHaveBeenLastCalledWith(0.02, 120);
});
