import type { Button } from "../os/types";
import type { System } from "../os/System";

/** Default physical keyboard mapping (when the active app is not taking text). */
export const KEYMAP: Record<string, Button> = {
  ArrowUp: "UP",
  ArrowDown: "DOWN",
  ArrowLeft: "LEFT",
  ArrowRight: "RIGHT",
  KeyX: "A",
  KeyZ: "B",
  KeyS: "X",
  KeyA: "Y",
  KeyQ: "L",
  KeyW: "R",
  Enter: "START",
  ShiftRight: "SELECT",
  Backspace: "B",
};

/** In text mode the arrows still drive the D-pad. */
const TEXT_MODE_BUTTONS: Record<string, Button> = {
  ArrowUp: "UP",
  ArrowDown: "DOWN",
  ArrowLeft: "LEFT",
  ArrowRight: "RIGHT",
};

export function attachKeyboard(system: System) {
  const held = new Map<string, { button: Button; source: symbol }>();
  const escape = Symbol("Escape");
  const isFormField = (t: EventTarget | null) =>
    t instanceof HTMLElement && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));

  const down = (e: KeyboardEvent) => {
    if (isFormField(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
    const button = system.wantsText ? TEXT_MODE_BUTTONS[e.code] : KEYMAP[e.code];
    if (held.has(e.code) || button) {
      e.preventDefault();
      if (button && !e.repeat && !held.has(e.code)) {
        const source = Symbol(e.code);
        held.set(e.code, { button, source });
        system.button(button, true, source);
      }
      return;
    }
    if (system.wantsText) {
      if (e.key === "Backspace") system.text("\b");
      else if (e.key === "Enter") system.text("\n");
      else if (e.key === "Escape") {
        system.button("SELECT", true, escape);
        system.button("SELECT", false, escape);
      }
      else if (e.key.length === 1 || Array.from(e.key).length === 1) system.text(e.key);
      else return;
      e.preventDefault();
    }
  };
  const up = (e: KeyboardEvent) => {
    const hold = held.get(e.code);
    if (!hold) return;
    held.delete(e.code);
    system.button(hold.button, false, hold.source);
  };
  const blur = () => {
    for (const { button, source } of held.values()) system.button(button, false, source);
    held.clear();
  };
  addEventListener("keydown", down);
  addEventListener("keyup", up);
  addEventListener("blur", blur);
  return () => {
    blur();
    removeEventListener("keydown", down);
    removeEventListener("keyup", up);
    removeEventListener("blur", blur);
  };
}

/** Standard-mapping gamepads, polled each frame. */
const PAD: [number, Button][] = [
  [0, "B"], // bottom face button = B (DS layout: A is right)
  [1, "A"],
  [2, "Y"],
  [3, "X"],
  [4, "L"],
  [5, "R"],
  [8, "SELECT"],
  [9, "START"],
  [12, "UP"],
  [13, "DOWN"],
  [14, "LEFT"],
  [15, "RIGHT"],
];
const GAMEPADS = Symbol("gamepads");
const padState = new WeakMap<System, Set<Button>>();

export function pollGamepads(system: System) {
  const pads = navigator.getGamepads?.() ?? [];
  const now = new Set<Button>();
  for (const p of pads) {
    if (!p) continue;
    for (const [i, b] of PAD) if (p.buttons[i]?.pressed) now.add(b);
    const [ax, ay] = [p.axes[0] ?? 0, p.axes[1] ?? 0];
    if (ax < -0.5) now.add("LEFT");
    if (ax > 0.5) now.add("RIGHT");
    if (ay < -0.5) now.add("UP");
    if (ay > 0.5) now.add("DOWN");
  }
  const before = padState.get(system);
  for (const [, b] of PAD) {
    const is = now.has(b);
    if (is !== (before?.has(b) ?? false)) system.button(b, is, GAMEPADS);
  }
  padState.set(system, now);
}
