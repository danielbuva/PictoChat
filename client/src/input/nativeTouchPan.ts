/** Keep native touch panning off an LCD gesture already claimed by the pointer handlers. */
export function preventNativeTouchPan(canvas: HTMLCanvasElement, ownsTouch: () => boolean) {
  const prevent = (event: TouchEvent) => {
    if (ownsTouch() && event.cancelable) event.preventDefault();
  };
  const options = { passive: false };
  canvas.addEventListener("touchstart", prevent, options);
  canvas.addEventListener("touchmove", prevent, options);
  return () => {
    canvas.removeEventListener("touchstart", prevent);
    canvas.removeEventListener("touchmove", prevent);
  };
}
