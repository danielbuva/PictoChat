import { afterEach, expect, it, vi } from "vitest";
import { readBindings, useControls } from "../../client/src/input/bindings";
import { attachKeyboard, pollGamepads } from "../../client/src/input/keyboard";
import type { System } from "../../client/src/os/System";

afterEach(() => {
  useControls.getState().reset();
  vi.unstubAllGlobals();
});

it("recovers defaults from an existing profile and preserves that profile when saving or resetting bindings", () => {
  const profile = '{"state":{"view":"flat"},"version":4}';
  const storage = new Map([["dualscreen:v1", profile]]);
  vi.stubGlobal("localStorage", { getItem: storage.get.bind(storage), setItem: storage.set.bind(storage) });
  expect(readBindings()).toMatchObject({ keyboard: { A: "KeyX", B: "KeyZ", B_ALTERNATE: "Backspace" }, gamepad: { A: 1, B: 0 } });

  const controls = useControls.getState();
  controls.setKeyboard("A", "KeyZ");
  controls.setGamepad("A", 0);
  expect(readBindings()).toMatchObject({ keyboard: { A: "KeyZ", B: "KeyX", B_ALTERNATE: "Backspace" }, gamepad: { A: 0, B: 1 } });
  controls.setKeyboard("A", "Escape");
  controls.setGamepad("A", 99);
  expect(readBindings()).toMatchObject({ keyboard: { A: "KeyZ" }, gamepad: { A: 0 } });
  expect(storage.get("dualscreen:v1")).toBe(profile);

  controls.reset();
  expect(readBindings()).toMatchObject({ keyboard: { A: "KeyX" }, gamepad: { A: 1 } });
  expect(storage.get("dualscreen:v1")).toBe(profile);
});

it("recovers defaults for malformed or duplicate stored bindings", () => {
  let saved = "{";
  vi.stubGlobal("localStorage", { getItem: () => saved });
  expect(readBindings()).toMatchObject({ keyboard: { A: "KeyX" }, gamepad: { A: 1 } });
  saved = JSON.stringify({ version: 1, keyboard: { A: "KeyZ" }, gamepad: { A: 6, B: -3 } });
  expect(readBindings()).toMatchObject({ keyboard: { A: "KeyX", B: "KeyZ" }, gamepad: { A: 6, B: 0 } });
});

it("releases the original keyboard target after a binding changes during a hold", () => {
  const button = vi.fn();
  const target = new EventTarget();
  vi.stubGlobal("HTMLElement", class {});
  vi.stubGlobal("addEventListener", target.addEventListener.bind(target));
  vi.stubGlobal("removeEventListener", target.removeEventListener.bind(target));
  const detach = attachKeyboard({ wantsText: false, button } as unknown as System);
  const key = (type: string, repeat = false) => target.dispatchEvent(Object.assign(new Event(type), { code: "KeyX", repeat }));
  try {
    key("keydown");
    useControls.getState().setKeyboard("B", "KeyX");
    key("keydown", true);
    key("keyup");
    key("keydown");
    target.dispatchEvent(new Event("blur"));
    key("keyup");
    expect(button.mock.calls.map(([b, down]) => [b, down])).toEqual([["A", true], ["A", false], ["B", true], ["B", false]]);
    expect(button.mock.calls[0][2]).toBe(button.mock.calls[1][2]);
    expect(button.mock.calls[2][2]).toBe(button.mock.calls[3][2]);
    expect(button.mock.calls[1][3]).toBeUndefined();
    expect(button.mock.calls[3][3]).toBe(true);
  } finally {
    detach();
  }
});

it("simulates standard gamepad buttons, stick directions, remapping while held and disconnect", () => {
  const button = vi.fn();
  const system = { button } as unknown as System;
  const pad = (pressed: number[], axes = [0, 0]) => ({
    id: "Simulated controller", connected: true, axes,
    buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i) })),
  });
  let pads: (ReturnType<typeof pad> | null)[] = [];
  vi.stubGlobal("navigator", { getGamepads: () => pads });
  const poll = (...connected: typeof pads) => {
    button.mockClear();
    pads = connected;
    pollGamepads(system);
    return button.mock.calls.map(([b, down]) => [b, down]);
  };

  expect(poll(pad([1, 12], [-0.6, -0.6]), pad([1]))).toEqual([["A", true], ["UP", true], ["LEFT", true]]);
  useControls.getState().setGamepad("B", 1);
  expect(poll(pad([1, 12], [-0.3, -0.6]), pad([1]))).toEqual([["LEFT", false]]);
  expect(poll(pad([], [0, -0.6]), pad([1]))).toEqual([]);
  expect(poll(pad([1]), null)).toEqual([["B", true], ["A", false], ["UP", false]]);
  expect(poll()).toEqual([["B", false]]);

  expect(poll(pad([6]))).toEqual([]);
  useControls.getState().setGamepad("L", 6);
  expect(poll(pad([6]))).toEqual([]);
  expect(poll(pad([]))).toEqual([]);
  expect(poll(pad([6]))).toEqual([["L", true]]);
  expect(poll(null)).toEqual([["L", false]]);
});

it("simulates Select release and cancellation across controller replacement and disconnect", () => {
  const button = vi.fn();
  const system = { button } as unknown as System;
  const pad = (id: string, pressed: boolean) => ({
    id, connected: true, axes: [],
    buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: i === 8 && pressed })),
  });
  let pads: (ReturnType<typeof pad> | null)[];
  vi.stubGlobal("navigator", { getGamepads: () => pads });
  const poll = (...connected: typeof pads) => {
    pads = connected;
    pollGamepads(system);
  };

  poll(pad("one", true));
  poll(pad("one", false));
  poll(pad("one", true));
  poll(pad("replacement", false));
  poll(pad("replacement", true), pad("two", true));
  poll(null, pad("two", false));
  poll(null, pad("two", true));
  poll();

  expect(button.mock.calls.filter(([, down]) => !down).map(([name, , , cancelled]) => [name, !!cancelled]))
    .toEqual([["SELECT", false], ["SELECT", true], ["SELECT", false], ["SELECT", true]]);
});
