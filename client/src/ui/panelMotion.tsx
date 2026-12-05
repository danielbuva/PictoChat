import { useLayoutEffect, useRef, type ComponentProps, type CSSProperties, type RefObject } from "react";
import { duration, motionMs } from "../motion/tokens";

// Motion can load on demand. Offline launchers work with native controls while it is uncached.
export const panelMotionReady = import("./panel-motion.css").catch(() => {});

const openers = new WeakMap<HTMLDialogElement, HTMLButtonElement>();

export function useShellDialog(initialFocus?: RefObject<HTMLElement | null>) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const node = dialog.current!;
    let active = true;
    const opener = document.activeElement;
    if (opener instanceof HTMLButtonElement && opener.getAttribute("aria-haspopup") === "dialog") openers.set(node, opener);
    void panelMotionReady.then(() => {
      if (!active) return;
      node.showModal();
      initialFocus?.current?.focus();
    });
    return () => {
      active = false;
      node.close();
    };
  }, [initialFocus]);
  return dialog;
}

function rememberDialogFrame(dialog: HTMLDialogElement) {
  const style = getComputedStyle(dialog);
  dialog.style.setProperty("--exit-opacity", style.opacity);
  dialog.style.setProperty("--exit-translate", style.translate);
  dialog.style.setProperty("--exit-backdrop", getComputedStyle(dialog, "::backdrop").opacity);
}

/** Release modality immediately while keeping a non-interactive exit in the top layer. */
export function dismissDialog(dialog: HTMLDialogElement | null, afterClose: () => void) {
  if (!dialog?.open) return;
  if (!dialog.showPopover || !getComputedStyle(dialog).getPropertyValue("--modal-rise")) {
    dialog.close();
    afterClose();
    return;
  }
  rememberDialogFrame(dialog);
  const opener = openers.get(dialog);
  dialog.close();
  opener?.focus({ preventScroll: true });
  dialog.dataset.state = "closing";
  dialog.inert = true;
  dialog.popover = "manual";
  dialog.showPopover();
  const clearExit = () => {
    dialog.hidePopover();
    dialog.removeAttribute("popover");
    delete dialog.dataset.state;
    dialog.inert = false;
  };
  const reopen = (event: Event) => {
    if (!dialog.isConnected) return;
    event.preventDefault();
    event.stopPropagation();
    window.clearTimeout(timeout);
    rememberDialogFrame(dialog);
    clearExit();
    dialog.showModal();
  };
  const timeout = window.setTimeout(() => {
    opener?.removeEventListener("click", reopen);
    if (!dialog.isConnected) return;
    clearExit();
    afterClose();
  }, motionMs(duration.quick, duration.instant));
  opener?.addEventListener("click", reopen, { once: true });
}

type Props = Omit<ComponentProps<"input">, "type" | "min" | "max" | "value"> & {
  min: number;
  max: number;
  value: number;
};

export function RangeControl({ min, max, value, ...input }: Props) {
  const fraction = max > min ? (value - min) / (max - min) : 0;
  return <span className="shell-range" style={{ "--range-value": fraction } as CSSProperties}>
    <i aria-hidden="true" />
    <input {...input} type="range" min={min} max={max} value={value} />
  </span>;
}
