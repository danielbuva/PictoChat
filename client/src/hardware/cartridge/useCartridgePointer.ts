import { useThree } from "@react-three/fiber";
import { useLayoutEffect, useRef } from "react";
import { Raycaster, Vector2 } from "three";

type Gesture = "move" | "rotate" | "press" | "blocked";

interface CartridgePointerInput {
  down(ray: Raycaster, rotate: boolean): Gesture | null;
  move(ray: Raycaster, gesture: "move" | "press"): void;
  rotate(dx: number, dy: number): void;
  canRotate(): boolean;
  finish(gesture: Gesture, moved: boolean, cancelled: boolean): void;
  grab(active: boolean): void;
}

interface CapturedPointer {
  gesture: Gesture;
  x: number;
  y: number;
  startX: number;
  startY: number;
  moved: boolean;
}

/** Capture on the canvas wrapper so the touch-screen bridge always sees events second. */
export function useCartridgePointer(enabled: boolean, input: CartridgePointerInput) {
  const { gl, camera } = useThree();
  const latest = useRef(input);
  latest.current = input;

  useLayoutEffect(() => {
    if (!enabled) return;
    const canvas = gl.domElement;
    const target = canvas.parentElement ?? canvas;
    const pointers = new Map<number, CapturedPointer>();
    const ray = new Raycaster();
    const ndc = new Vector2();
    let primary: number | null = null;
    let bounds: DOMRect;

    function rayAt(event: PointerEvent) {
      ndc.set(2 * (event.clientX - bounds.left) / bounds.width - 1, 1 - 2 * (event.clientY - bounds.top) / bounds.height);
      ray.setFromCamera(ndc, camera);
      return ray;
    }

    function consume(event: Event) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }

    function down(event: PointerEvent) {
      if (event.target !== canvas) return;
      const first = pointers.size === 0;
      if (first && (!event.isPrimary || (event.button !== 0 && event.button !== 2))) return;
      if (first) bounds = canvas.getBoundingClientRect();
      const gesture = first
        ? latest.current.down(rayAt(event), event.shiftKey || event.button === 2)
        : latest.current.canRotate() ? "rotate" : "blocked";
      if (!gesture) return;
      consume(event);
      const { pointerId: id, clientX: x, clientY: y } = event;
      pointers.set(id, { gesture, x, y, startX: x, startY: y, moved: false });
      canvas.setPointerCapture(id);
      if (first) {
        primary = id;
        latest.current.grab(true);
      }
    }

    function move(event: PointerEvent) {
      const pointer = pointers.get(event.pointerId);
      if (!pointer) return;
      consume(event);
      const { clientX: x, clientY: y } = event;
      if ((x === pointer.x && y === pointer.y) || (!pointer.moved && Math.hypot(x - pointer.startX, y - pointer.startY) < 4)) return;
      if (pointer.gesture === "move" && Array.from(pointers.values()).some((other) => other.gesture === "rotate")) return;
      pointer.moved = true;
      if (pointer.gesture === "rotate") latest.current.rotate(x - pointer.x, y - pointer.y);
      if (pointer.gesture === "press" || pointer.gesture === "move") {
        latest.current.move(rayAt(event), pointer.gesture);
      }
      pointer.x = x;
      pointer.y = y;
    }

    function release(id: number, cancelled: boolean) {
      const pointer = pointers.get(id);
      if (!pointer) return;
      pointers.delete(id);
      if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
      if (id === primary) {
        primary = null;
        latest.current.finish(pointer.gesture, pointer.moved, cancelled);
      }
      if (pointers.size === 0) latest.current.grab(false);
    }

    function end(event: PointerEvent) {
      if (!pointers.has(event.pointerId)) return;
      consume(event);
      if (event.type === "pointerup") move(event);
      release(event.pointerId, event.type !== "pointerup");
    }

    function cancel() {
      for (const id of pointers.keys()) release(id, true);
    }

    function wheel(event: WheelEvent) {
      if (event.target !== canvas || !latest.current.canRotate() || !event.deltaY) return;
      consume(event);
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 120 : 1;
      const delta = Math.max(-80, Math.min(80, event.deltaY * unit));
      latest.current.rotate(delta * 1.8, 0);
    }

    function contextMenu(event: MouseEvent) {
      if (event.target === canvas && (pointers.size || latest.current.canRotate())) consume(event);
    }

    target.addEventListener("pointerdown", down, true);
    target.addEventListener("pointermove", move, true);
    target.addEventListener("pointerup", end, true);
    target.addEventListener("pointercancel", end, true);
    target.addEventListener("lostpointercapture", end, true);
    target.addEventListener("wheel", wheel, { capture: true, passive: false });
    target.addEventListener("contextmenu", contextMenu, true);
    window.addEventListener("blur", cancel);
    return () => {
      cancel();
      target.removeEventListener("pointerdown", down, true);
      target.removeEventListener("pointermove", move, true);
      target.removeEventListener("pointerup", end, true);
      target.removeEventListener("pointercancel", end, true);
      target.removeEventListener("lostpointercapture", end, true);
      target.removeEventListener("wheel", wheel, true);
      target.removeEventListener("contextmenu", contextMenu, true);
      window.removeEventListener("blur", cancel);
    };
  }, [enabled, gl, camera]);
}
