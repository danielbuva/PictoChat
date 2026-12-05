import type { KeyboardEvent } from "react";

export function moveRadio(event: KeyboardEvent<HTMLSpanElement>, index: number, count: number) {
  if (event.key === "Enter" || event.key === " ") event.stopPropagation();
  const forward = event.key === "ArrowRight" || event.key === "ArrowDown";
  const backward = event.key === "ArrowLeft" || event.key === "ArrowUp";
  if (!forward && !backward) return;
  event.preventDefault();
  event.stopPropagation();
  const next = (index + (forward ? 1 : -1) + count) % count;
  event.currentTarget.querySelectorAll("button")[next]?.focus();
  return next;
}
