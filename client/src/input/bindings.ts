import { create } from "zustand";
import type { Button } from "../os/types";

export const BUTTON_LABELS = {
  UP: "Up", DOWN: "Down", LEFT: "Left", RIGHT: "Right",
  A: "A", B: "B", X: "X", Y: "Y", L: "L", R: "R", START: "Start", SELECT: "Select",
} satisfies Record<Button, string>;

const KEYBOARD_DEFAULTS = {
  UP: "ArrowUp", DOWN: "ArrowDown", LEFT: "ArrowLeft", RIGHT: "ArrowRight",
  A: "KeyX", B: "KeyZ", X: "KeyS", Y: "KeyA", L: "KeyQ", R: "KeyW",
  START: "Enter", SELECT: "ShiftRight", B_ALTERNATE: "Backspace",
};

export type KeyboardSlot = keyof typeof KEYBOARD_DEFAULTS;
export const KEYBOARD_SLOTS = Object.keys(KEYBOARD_DEFAULTS) as KeyboardSlot[];
export const DS_BUTTONS = Object.keys(BUTTON_LABELS) as Button[];

// Keep the order in which the console has always received simultaneous pad events.
export const GAMEPAD_DEFAULTS: Readonly<Record<Button, number>> = {
  B: 0, A: 1, Y: 2, X: 3, L: 4, R: 5, SELECT: 8, START: 9,
  UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15,
};

export const GAMEPAD_BUTTON_COUNT = 17;

const STORAGE_KEY = "dualscreen:controls";
const STORAGE_VERSION = 1;

interface Bindings {
  keyboard: Record<KeyboardSlot, string>;
  gamepad: Record<Button, number>;
}

export function isBindableKey(code: unknown): code is string {
  return typeof code === "string" && /^[a-z][a-z0-9]{0,31}$/i.test(code)
    && !/^(Unidentified|Escape|Tab|(?:Alt|Control|Meta|OS)(?:Left|Right))$/.test(code);
}

function isGamepadButton(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value < GAMEPAD_BUTTON_COUNT;
}

function readMap<K extends string, V>(saved: unknown, defaults: Record<K, V>, isValue: (v: unknown) => v is V): Record<K, V> {
  if (!saved || typeof saved !== "object") return defaults;
  const result = { ...defaults };
  const used = new Set<V>();
  for (const slot of Object.keys(defaults) as K[]) {
    const value = (saved as Record<K, unknown>)[slot];
    if (isValue(value)) result[slot] = value;
    if (used.has(result[slot])) return defaults;
    used.add(result[slot]);
  }
  return result;
}

export function readBindings(): Bindings {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    if (saved?.version === STORAGE_VERSION) {
      return {
        keyboard: readMap(saved.keyboard, KEYBOARD_DEFAULTS, isBindableKey),
        gamepad: readMap(saved.gamepad, GAMEPAD_DEFAULTS, isGamepadButton),
      };
    }
  } catch { /* Storage can be disabled or contain corrupted JSON. */ }
  return { keyboard: KEYBOARD_DEFAULTS, gamepad: GAMEPAD_DEFAULTS };
}

/** A taken input swaps with the target's previous input. */
function rebind<K extends string, V>(bindings: Record<K, V>, target: K, value: V): Record<K, V> {
  const result = { ...bindings };
  const taken = (Object.keys(bindings) as K[]).find((slot) => bindings[slot] === value);
  if (taken) result[taken] = bindings[target];
  result[target] = value;
  return result;
}

function byGamepadIndex(gamepad: Bindings["gamepad"]): ReadonlyMap<number, Button> {
  return new Map(DS_BUTTONS.map((button) => [gamepad[button], button]));
}

interface Controls extends Bindings {
  byGamepadIndex: ReadonlyMap<number, Button>;
  setKeyboard(slot: KeyboardSlot, code: string): void;
  setGamepad(button: Button, index: number): void;
  reset(): void;
}

export const useControls = create<Controls>((set, get) => {
  const save = (bindings: Bindings) => {
    set({ ...bindings, byGamepadIndex: byGamepadIndex(bindings.gamepad) });
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: STORAGE_VERSION, ...bindings }));
    } catch { /* The controls still work for the current session. */ }
  };
  const initial = readBindings();
  return {
    ...initial,
    byGamepadIndex: byGamepadIndex(initial.gamepad),
    setKeyboard: (slot, code) => {
      if (!isBindableKey(code)) return;
      const { keyboard, gamepad } = get();
      save({ keyboard: rebind(keyboard, slot, code), gamepad });
    },
    setGamepad: (button, index) => {
      if (!isGamepadButton(index)) return;
      const { keyboard, gamepad } = get();
      save({ keyboard, gamepad: rebind(gamepad, button, index) });
    },
    reset: () => save({ keyboard: KEYBOARD_DEFAULTS, gamepad: GAMEPAD_DEFAULTS }),
  };
});
