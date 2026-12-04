import { useEffect, type RefObject } from "react";

export function useRevealFocusedFlatPad(
  open: boolean,
  trigger: RefObject<HTMLButtonElement | null>,
  setOpen: (open: boolean) => void,
) {
  useEffect(() => {
    if (!open) return;
    // Keep the flyout open for pointer use until it would cover a keyboard-focused pad.
    const revealPad = ({ target }: FocusEvent) => {
      if (!(target instanceof HTMLElement) || !target.matches(".flat-controls .pad:focus-visible")) return;
      const panel = trigger.current?.parentElement?.querySelector('[role="dialog"]')?.getBoundingClientRect();
      const pad = target.getBoundingClientRect();
      if (panel && pad.left < panel.right && pad.right > panel.left && pad.top < panel.bottom && pad.bottom > panel.top) {
        setOpen(false);
      }
    };
    document.addEventListener("focusin", revealPad);
    return () => document.removeEventListener("focusin", revealPad);
  }, [open, trigger, setOpen]);
}
