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

/** In text mode the arrows still drive the D-pad and modifiers keep shoulder roles. */
const TEXT_MODE_BUTTONS: Record<string, Button> = {
  ArrowUp: "UP",
  ArrowDown: "DOWN",
  ArrowLeft: "LEFT",
  ArrowRight: "RIGHT",
};

export function attachKeyboard(system: System) {
  const isFormField = (t: EventTarget | null) =>
    t instanceof HTMLElement && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));

  const down = (e: KeyboardEvent) => {
    if (isFormField(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
    if (system.wantsText) {
      const b = TEXT_MODE_BUTTONS[e.code];
      if (b) {
        system.button(b, true);
        e.preventDefault();
        return;
      }
      if (e.key === "Backspace") system.text("\b");
      else if (e.key === "Enter") system.text("\n");
      else if (e.key === "Escape") system.button("SELECT", true), system.button("SELECT", false);
      else if (e.key.length === 1 || Array.from(e.key).length === 1) system.text(e.key);
      else return;
      e.preventDefault();
      return;
    }
    const b = KEYMAP[e.code];
    if (!b) return;
    e.preventDefault();
    if (!e.repeat) system.button(b, true);
  };
  const up = (e: KeyboardEvent) => {
    const b = KEYMAP[e.code] ?? TEXT_MODE_BUTTONS[e.code];
    if (b) system.button(b, false);
  };
  const blur = () => {
    for (const b of [...system.heldButtons]) system.button(b, false);
  };
  addEventListener("keydown", down);
  addEventListener("keyup", up);
  addEventListener("blur", blur);
  return () => {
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
const padState = new Map<Button, boolean>();

export function pollGamepads(system: System) {
  const pads = navigator.getGamepads?.() ?? [];
  const now = new Map<Button, boolean>();
  for (const p of pads) {
    if (!p) continue;
    for (const [i, b] of PAD) if (p.buttons[i]?.pressed) now.set(b, true);
    const [ax, ay] = [p.axes[0] ?? 0, p.axes[1] ?? 0];
    if (ax < -0.5) now.set("LEFT", true);
    if (ax > 0.5) now.set("RIGHT", true);
    if (ay < -0.5) now.set("UP", true);
    if (ay > 0.5) now.set("DOWN", true);
  }
  for (const [, b] of PAD) {
    const was = padState.get(b) ?? false;
    const is = now.get(b) ?? false;
    if (was !== is) system.button(b, is);
    padState.set(b, is);
  }
}
