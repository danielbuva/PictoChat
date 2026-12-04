import { useSyncExternalStore } from "react";

interface StylusControl {
  removed(): boolean;
  toggle(): void;
}

let active: StylusControl | undefined;
const listeners = new Set<() => void>();

function notify() {
  for (const listener of listeners) listener();
}

export function subscribeStylus(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function stylusRemoved() {
  return active?.removed();
}

export function useStylusRemoved() {
  return useSyncExternalStore(subscribeStylus, stylusRemoved);
}

export function toggleStylus() {
  active?.toggle();
}

export function registerStylus(control: StylusControl) {
  active = control;
  notify();
  return {
    changed() { if (active === control) notify(); },
    dispose() {
      if (active !== control) return;
      active = undefined;
      notify();
    },
  };
}
