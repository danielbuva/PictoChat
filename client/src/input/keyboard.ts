import type { Button } from "../os/types";
import type { System } from "../os/System";
import { GAMEPAD_BUTTON_COUNT, GAMEPAD_DEFAULTS, KEYBOARD_SLOTS, useControls } from "./bindings";

/** In text mode the arrows still drive the D-pad. */
const TEXT_MODE_BUTTONS = new Map<string, Button>([
  ["ArrowUp", "UP"], ["ArrowDown", "DOWN"], ["ArrowLeft", "LEFT"], ["ArrowRight", "RIGHT"],
]);

const textModifiers = (e: KeyboardEvent) => ({ shift: !!e.shiftKey, caps: e.getModifierState?.("CapsLock") ?? false });

export function attachKeyboard(system: System) {
  const held = new Map<string, { button: Button; source: symbol }>();
  const escape = Symbol("Escape");
  const isFormField = (t: EventTarget | null) =>
    t instanceof HTMLElement && (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName));

  const down = (e: KeyboardEvent) => {
    if (e.defaultPrevented || isFormField(e.target) || e.metaKey) return;
    const wantsText = system.wantsText;
    const chat = wantsText && system.activeAppId === "picturechat";
    if ((e.ctrlKey || e.altKey) && !(chat && e.getModifierState?.("AltGraph"))) return;
    // Leave native activation keys with the focused web control.
    if ((e.key === "Enter" || e.key === " ") && e.target instanceof HTMLElement
      && e.target.closest("button, a[href], summary")) return;
    const keyboard = useControls.getState().keyboard;
    const slot = wantsText ? undefined : KEYBOARD_SLOTS.find((slot) => keyboard[slot] === e.code);
    const button = wantsText ? TEXT_MODE_BUTTONS.get(e.code) : slot === "B_ALTERNATE" ? "B" : slot;
    if (held.has(e.code) || button) {
      e.preventDefault();
      if (button && !e.repeat && !held.has(e.code)) {
        const source = Symbol(e.code);
        held.set(e.code, { button, source });
        system.button(button, true, source);
      }
      return;
    }
    if (wantsText) {
      const modifiers = chat ? textModifiers(e) : undefined;
      if (e.key === "Backspace") system.text("\b", modifiers);
      else if (e.key === "Enter") system.text("\n", modifiers);
      else if (e.key === "Escape" && chat) system.text("\x1b");
      else if (e.key === "Escape") {
        system.button("SELECT", true, escape);
        system.button("SELECT", false, escape);
      }
      else if (chat && (e.key === "Shift" || e.key === "CapsLock")) {
        if (!e.repeat) system.text(e.key, modifiers);
        return;
      }
      else if ((!chat || !e.isComposing) && Array.from(e.key).length === 1) system.text(e.key, modifiers);
      else return;
      e.preventDefault();
    }
  };
  const up = (e: KeyboardEvent) => {
    if ((e.key === "Shift" || e.key === "CapsLock") && system.activeAppId === "picturechat" && system.wantsText) {
      system.text("", textModifiers(e));
    }
    const hold = held.get(e.code);
    if (!hold) return;
    held.delete(e.code);
    system.button(hold.button, false, hold.source);
  };
  const blur = () => {
    for (const { button, source } of held.values()) system.button(button, false, source, true);
    held.clear();
    if (system.activeAppId === "picturechat" && system.wantsText) system.text("", { shift: false, caps: false });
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
const PAD_BUTTONS = Object.keys(GAMEPAD_DEFAULTS) as Button[];
const GAMEPADS = Symbol("gamepads");
interface PadState {
  id: string;
  held: Map<number, Button | undefined>;
}
const padState = new WeakMap<System, { pads: Map<number, PadState>; pressed: Set<Button> }>();

type PageRouter = ReturnType<typeof import("./controllerPage").createPageRouter>;
let pageRouter: PageRouter | undefined;
let loadRouter: Promise<void> | undefined;

export function pollGamepads(system: System) {
  const pads = navigator.getGamepads?.() ?? [];
  let state = padState.get(system);
  if (!state) {
    if (!pads.some((pad) => pad?.connected)) return;
    state = { pads: new Map(), pressed: new Set() };
    padState.set(system, state);
  }
  if (!loadRouter && typeof document !== "undefined") {
    loadRouter = import("./controllerPage").then(({ createPageRouter }) => {
      pageRouter = createPageRouter(() => {
        const current = padState.get(system);
        for (const button of current?.pressed ?? []) system.button(button, false, GAMEPADS, true);
        current?.pressed.clear();
      });
    }).catch(() => {
      window.addEventListener("online", () => { loadRouter = undefined; }, { once: true });
    });
  }
  const consume = pageRouter ? pageRouter(pads, system.power === "off")
    : typeof document !== "undefined" && (system.power === "off" || !!document.querySelector("dialog[open], [role=dialog], .accessory-panel"));
  const { byGamepadIndex } = useControls.getState();
  const now = new Set<Button>();
  let cancelled: Set<Button> | undefined;
  for (const [padIndex, input] of state.pads) {
    const pad = pads[padIndex];
    if (pad?.connected && pad.id === input.id) continue;
    for (const button of input.held.values()) if (button) (cancelled ??= new Set()).add(button);
    state.pads.delete(padIndex);
  }
  for (const [padIndex, pad] of pads.entries()) {
    if (!pad?.connected) continue;
    let input = state.pads.get(padIndex);
    if (!input) {
      input = { id: pad.id, held: new Map() };
      state.pads.set(padIndex, input);
    }
    for (let i = 0; i < GAMEPAD_BUTTON_COUNT; i++) {
      if (!pad.buttons[i]?.pressed) {
        const button = cancelled && input.held.get(i);
        // A real release of the same console button still counts on another controller.
        if (button) cancelled?.delete(button);
        input.held.delete(i);
        continue;
      }
      // A held physical button keeps its original target until it is released.
      if (!input.held.has(i)) input.held.set(i, byGamepadIndex.get(i));
      const button = input.held.get(i);
      if (button) now.add(button);
    }
    const ax = pad.axes[0] ?? 0;
    const ay = pad.axes[1] ?? 0;
    if (ax < -0.5) now.add("LEFT");
    if (ax > 0.5) now.add("RIGHT");
    if (ay < -0.5) now.add("UP");
    if (ay > 0.5) now.add("DOWN");
  }
  if (consume) now.clear();
  for (const b of PAD_BUTTONS) {
    const is = now.has(b);
    if (is !== state.pressed.has(b)) system.button(b, is, GAMEPADS, !is && (consume || cancelled?.has(b)));
  }
  state.pressed = now;
  if (state.pads.size === 0) padState.delete(system);
}
