import { useEffect } from "react";

function backdropTarget(event: MouseEvent) {
  const target = event.target;
  if (!(target instanceof HTMLDialogElement) || !target.matches(":modal")) return;
  const { left, right, top, bottom } = target.getBoundingClientRect();
  if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) return target;
}

/** Send a backdrop click through the same cancellation path as Escape. */
export function useModalBackdrop() {
  useEffect(() => {
    let pressed: HTMLDialogElement | undefined;
    const onPointerDown = (event: PointerEvent) => {
      pressed = event.isPrimary && event.button === 0 ? backdropTarget(event) : undefined;
    };
    const onPointerCancel = () => { pressed = undefined; };
    const onClick = (event: MouseEvent) => {
      const dialog = pressed;
      pressed = undefined;
      // Both ends must be outside. A drag starting inside may be selecting text.
      if (!event.detail || !dialog || dialog !== backdropTarget(event)) return;
      if (typeof dialog.requestClose === "function") dialog.requestClose();
      else if (dialog.dispatchEvent(new Event("cancel", { cancelable: true }))) dialog.close();
    };
    const controller = new AbortController();
    const capture = { capture: true, signal: controller.signal };
    document.addEventListener("pointerdown", onPointerDown, capture);
    document.addEventListener("pointercancel", onPointerCancel, capture);
    document.addEventListener("click", onClick, capture);
    return () => controller.abort();
  }, []);
}
