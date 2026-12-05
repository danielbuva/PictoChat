import { useControls } from "./bindings";
import { GAMEPAD_NAMES } from "./padNames";
import "./controllerPage.css";

const controls = 'button, a[href], summary, select, textarea, input:not([type="hidden"]), [tabindex]';
const panels = 'dialog[open], [role="dialog"], .accessory-panel';
const spareOrder = [11, 10, 6, 7, 8, 9, 4, 5, 2, 3, 0, 1, 12, 13, 14, 15];

function visible(el: HTMLElement) {
  return !el.matches(":disabled, [aria-disabled=true]") && !el.closest("[hidden], [inert]") && el.getClientRects().length > 0;
}

function targets(root: ParentNode) {
  return [...root.querySelectorAll<HTMLElement>(controls)].filter(el => el.tabIndex >= 0 && visible(el)
    && !el.closest(".flat-controls .pad:not([aria-haspopup])"));
}

function currentPanel() {
  const open = [...document.querySelectorAll<HTMLElement>(panels)].filter(visible);
  const modals = open.filter(p => p instanceof HTMLDialogElement);
  const focused = document.activeElement?.closest<HTMLElement>(panels);
  if (focused instanceof HTMLDialogElement && modals.includes(focused)) return focused;
  return modals.at(-1) ?? (focused && open.includes(focused) ? focused : open.at(-1));
}

function move(root: ParentNode, delta: number) {
  const nodes = targets(root);
  if (!nodes.length) return;
  const index = nodes.indexOf(document.activeElement as HTMLElement);
  const next = index < 0 ? (delta > 0 ? 0 : nodes.length - 1) : (index + delta + nodes.length) % nodes.length;
  nodes[next].focus();
}

function adjust(el: HTMLElement | null, direction: number) {
  if (el instanceof HTMLSelectElement) {
    const options = [...el.options].filter(option => !option.disabled && !option.closest("optgroup:disabled"));
    const next = options[options.indexOf(el.selectedOptions[0]) + direction];
    if (next) { el.value = next.value; el.dispatchEvent(new Event("change", { bubbles: true })); }
    return true;
  }
  if (el instanceof HTMLInputElement && el.type === "range") {
    direction > 0 ? el.stepUp() : el.stepDown();
    el.dispatchEvent(new Event("input", { bubbles: true }));
    return true;
  }
  if (el?.getAttribute("role") === "radio") {
    const radios = [...(el.closest('[role="radiogroup"]')?.querySelectorAll<HTMLElement>('[role="radio"]') ?? [])].filter(visible);
    const next = radios[(radios.indexOf(el) + direction + radios.length) % radios.length];
    next?.click(); next?.focus();
    return true;
  }
  return false;
}

function back(panel: HTMLElement) {
  if (panel instanceof HTMLDialogElement) {
    // Match native Escape, including dialogs that cancel dismissal while a write is in flight.
    if (panel.dispatchEvent(new Event("cancel", { cancelable: true })) && panel.open) panel.close();
    return;
  }
  const previous = panel.querySelector<HTMLButtonElement>("[data-controller-back]");
  if (previous) { previous.click(); return; }
  for (let parent = panel.parentElement; parent; parent = parent.parentElement) {
    const toggle = parent.querySelector<HTMLButtonElement>(":scope > button[aria-expanded=true]");
    if (toggle) { toggle.click(); toggle.focus(); return; }
  }
}

function neutral(pad: Gamepad) {
  return !pad.buttons.some(button => button?.pressed) && [0, 1, 3].every(i => Math.abs(pad.axes[i] ?? 0) < 0.45);
}

export function createPageRouter(release: () => void) {
  // The first page of a release can still be uncontrolled when the controller connects.
  if (import.meta.env.PROD && "serviceWorker" in navigator) {
    void navigator.serviceWorker.ready.then(registration => registration.active?.postMessage({ type: "warm-controller" })).catch(() => {});
  }

  let pageMode = false;
  let waitNeutral = false;
  let connected: string | undefined;
  let lastSpare: number | undefined;
  let owner = -1;
  let previousAction = "";
  let previousMenu = false;
  let stickSince = 0;
  let wasOff = false;
  let scopeDirty = true;
  let scope: HTMLElement | undefined;
  let hint: HTMLParagraphElement | undefined;
  let removeHint: ReturnType<typeof setTimeout> | undefined;
  let lastSelection: HTMLElement | null = null;
  const openers = new WeakMap<HTMLElement, HTMLElement>();

  // React can replace a panel after a lazy import. Avoid scanning the DOM in the gameplay frame loop.
  new MutationObserver(changes => {
    if (changes.some(change => change.target !== hint)) scopeDirty = true;
  }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["open", "aria-expanded", "hidden"] });

  function note(message: string) {
    clearTimeout(removeHint);
    hint ??= document.createElement("p");
    hint.className = "controller-hint";
    hint.setAttribute("role", "status");
    hint.textContent = message;
    (scope instanceof HTMLDialogElement ? scope : document.body).append(hint);
    removeHint = setTimeout(() => hint?.remove(), 6500);
  }
  function leave() {
    pageMode = false; waitNeutral = true; previousAction = "";
    delete document.documentElement.dataset.controllerNavigation;
    hint?.remove();
  }
  function suspend() {
    release();
    leave();
  }
  window.addEventListener("blur", suspend);
  document.addEventListener("visibilitychange", () => { if (document.hidden) suspend(); });

  return (pads: readonly (Gamepad | null)[], off: boolean): boolean => {
    const current = pads[owner];
    const active = current?.connected && !neutral(current) ? current : pads.find(p => p?.connected && !neutral(p));
    const pad = active ?? (current?.connected ? current : pads.find(p => p?.connected));
    if (!pad) {
      if (connected !== undefined) suspend();
      connected = undefined; owner = -1; previousMenu = false; stickSince = 0;
      return false;
    }
    const changedPad = owner !== pads.indexOf(pad) || connected !== pad.id;
    if (changedPad) { previousMenu = false; stickSince = 0; }
    owner = pads.indexOf(pad);
    const { gamepad, byGamepadIndex } = useControls.getState();
    const spare = spareOrder.find(i => pad.buttons[i] && !byGamepadIndex.has(i));
    if (!changedPad && spare !== lastSpare && spare !== undefined && pad.buttons[spare].pressed) previousMenu = true;
    lastSpare = spare;
    const upStick = (pad.axes[3] ?? 0) < -0.8;
    if (!upStick) stickSince = 0;
    else if (!stickSince) stickSince = performance.now();
    const menu = (spare !== undefined && pad.buttons[spare].pressed) || (!!stickSince && performance.now() - stickSince >= 650);
    const menuEdge = menu && !previousMenu;
    previousMenu = menu;
    const entering = connected === undefined || (off && !wasOff);
    connected = pad.id;
    const poweredOn = !off && wasOff;
    wasOff = off;

    if (scopeDirty) {
      scopeDirty = false;
      const next = currentPanel();
      if (scope !== next) {
        const returnTo = scope && openers.get(scope);
        if (returnTo?.isConnected && (!next || next.contains(returnTo))) returnTo.focus();
        if (next && lastSelection?.isConnected && !next.contains(lastSelection)) openers.set(next, lastSelection);
        if (!next && !pageMode) delete document.documentElement.dataset.controllerNavigation;
        waitNeutral = true;
        lastSelection = null;
        scope = next;
      }
    }
    if (entering || menuEdge) {
      const gesture = spare === undefined
        ? (pad.axes.length >= 4 ? "Hold the right stick up for page controls." : "Use the page controls when the console is off.")
        : `${GAMEPAD_NAMES[spare]} opens page controls.`;
      if (menuEdge && (scope || pageMode)) {
        if (scope) back(scope); else leave();
        waitNeutral = true;
      } else if (menuEdge || off) {
        pageMode = true; waitNeutral = true;
        const power = document.querySelector<HTMLElement>("[data-testid=power-on]");
        const launcher = off && power && visible(power) ? power : document.querySelector<HTMLElement>(".menu-toggle");
        const first = scope ? targets(scope)[0] : launcher;
        first?.focus();
        note(`${gesture} Up/down moves, left/right adjusts. ${GAMEPAD_NAMES[gamepad.A]} selects. ${GAMEPAD_NAMES[gamepad.B]} goes back.`);
      } else note(gesture);
    }
    if (poweredOn && pageMode) leave();
    if (document.hidden || !document.hasFocus()) { waitNeutral = true; return true; }
    if (waitNeutral) {
      if (pads.every(p => !p?.connected || neutral(p))) {
        waitNeutral = false;
        previousAction = "";
      }
      return true;
    }
    if (!scope && !pageMode) { previousAction = ""; return false; }
    document.documentElement.dataset.controllerNavigation = "";
    const held = (button: keyof typeof gamepad) => pad.buttons[gamepad[button]]?.pressed;
    const ax = pad.axes[0] ?? 0, ay = pad.axes[1] ?? 0;
    const action = held("B") ? "back" : held("A") ? "select"
      : held("UP") || ay < -0.55 ? "up" : held("DOWN") || ay > 0.55 ? "down"
      : held("LEFT") || ax < -0.55 ? "left" : held("RIGHT") || ax > 0.55 ? "right" : "";
    if (action && action !== previousAction) {
      const active = document.activeElement as HTMLElement | null;
      const root = scope ?? document.querySelector(".app") ?? document.body;
      if (action === "back") {
        if (scope) back(scope); else leave();
        waitNeutral = true;
      } else if (action === "select") {
        if (active && root.contains(active) && active.matches(controls) && visible(active)) {
          lastSelection = active; active.click();
        } else move(root, 1);
      } else if (action === "up" || action === "down" ||
        !adjust(active && root.contains(active) ? active : null, action === "right" ? 1 : -1)) {
        move(root, action === "up" || action === "left" ? -1 : 1);
      }
    }
    previousAction = action;
    return true;
  };
}
