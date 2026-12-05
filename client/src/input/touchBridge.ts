import * as THREE from "three";
import { SCREEN_H, SCREEN_W } from "@dualscreen/shared";
import type { System } from "../os/System";
import { preventNativeTouchPan } from "./nativeTouchPan";

/** Ray through a CSS pointer coordinate. Reuse the scratch objects on high-frequency moves. */
export function pointerRay(canvas: HTMLCanvasElement, camera: THREE.Camera, x: number, y: number,
  ray = new THREE.Raycaster(), ndc = new THREE.Vector2()) {
  const rect = canvas.getBoundingClientRect();
  ndc.set(2 * (x - rect.left) / rect.width - 1, 1 - 2 * (y - rect.top) / rect.height);
  ray.setFromCamera(ndc, camera);
  return ray;
}

export function frontmostVisible(ray: THREE.Raycaster, root: THREE.Object3D) {
  for (const { object } of ray.intersectObject(root, true)) {
    let ancestor: THREE.Object3D | null = object;
    while (ancestor?.visible) ancestor = ancestor.parent;
    if (!ancestor) return object;
  }
}

/**
 * Maps browser pointer events onto the 3D bottom screen.
 *
 * Registered as a *capturing* listener on the canvas so it runs before
 * OrbitControls: a pointerdown that lands on the touch screen is consumed
 * (stopImmediatePropagation) and can never rotate the camera. Moves are
 * projected onto the screen's plane (not the mesh), so strokes stay continuous
 * when the stylus slides past the edge, and coalesced events are used for
 * gap-free high-frequency drawing.
 */
export function attachTouchBridge(opts: {
  canvas: HTMLCanvasElement;
  camera: () => THREE.Camera;
  screen: () => THREE.Mesh | null;
  system: System;
  /** A press landed on the exposed LCD. */
  onScreenPress?(): void;
  /** Physical size of the screen plane in its local units. */
  size: () => { w: number; h: number };
}) {
  const { canvas, system } = opts;
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const plane = new THREE.Plane();
  const hit = new THREE.Vector3();
  const local = new THREE.Vector3();
  const normal = new THREE.Vector3();
  let activeId: number | null = null;
  let activeTouch = false;

  function toScreen(clientX: number, clientY: number, requireInside: boolean) {
    const mesh = opts.screen();
    if (!mesh) return null;
    pointerRay(canvas, opts.camera(), clientX, clientY, ray, ndc);
    if (requireInside) {
      const hits = ray.intersectObject(mesh, false);
      // Must be the nearest thing under the pointer (lid or buttons may occlude).
      if (!hits.length) return null;
      hit.copy(hits[0].point);
    } else {
      mesh.updateWorldMatrix(true, false);
      normal.set(0, 0, 1).transformDirection(mesh.matrixWorld);
      plane.setFromNormalAndCoplanarPoint(normal, hit.setFromMatrixPosition(mesh.matrixWorld));
      if (!ray.ray.intersectPlane(plane, hit)) return null;
    }
    local.copy(hit);
    mesh.worldToLocal(local);
    const { w, h } = opts.size();
    return { x: (local.x / w + 0.5) * SCREEN_W, y: (0.5 - local.y / h) * SCREEN_H };
  }

  const onDown = (e: PointerEvent) => {
    if (activeId !== null || e.button > 0) return;
    const mesh = opts.screen();
    if (!mesh) return;
    const p = toScreen(e.clientX, e.clientY, true);
    if (!p) return;
    let root: THREE.Object3D = mesh;
    while (root.parent) root = root.parent;
    if (frontmostVisible(ray, root) !== mesh) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    activeId = e.pointerId;
    activeTouch = e.pointerType === "touch";
    canvas.setPointerCapture(e.pointerId);
    opts.onScreenPress?.();
    system.touch({ phase: "down", ...p, timeStamp: e.timeStamp });
    system.flushTouch();
  };

  const onMove = (e: PointerEvent) => {
    if (e.pointerId !== activeId) return;
    e.stopImmediatePropagation();
    const events = e.getCoalescedEvents?.();
    let touched = false;
    for (const ev of events?.length ? events : [e]) {
      const p = toScreen(ev.clientX, ev.clientY, false);
      if (!p) continue;
      system.touch({ phase: "move", ...p, timeStamp: ev.timeStamp });
      touched = true;
    }
    if (touched) system.flushTouch();
  };

  const finish = (e: PointerEvent) => {
    if (e.pointerId !== activeId) return;
    e.stopImmediatePropagation();
    const p = e.type === "pointerup" ? toScreen(e.clientX, e.clientY, false) : null;
    system.touch(p ? { phase: "up", ...p, timeStamp: e.timeStamp } : { phase: "cancel", x: -1, y: -1 });
    system.flushTouch();
    activeId = null;
    activeTouch = false;
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
  };

  canvas.addEventListener("pointerdown", onDown, { capture: true });
  canvas.addEventListener("pointermove", onMove, { capture: true });
  canvas.addEventListener("pointerup", finish, { capture: true });
  canvas.addEventListener("pointercancel", finish, { capture: true });
  canvas.addEventListener("lostpointercapture", finish, { capture: true });
  const restoreNativePan = preventNativeTouchPan(canvas, () => activeTouch);
  return () => {
    restoreNativePan();
    if (activeId !== null) {
      const id = activeId;
      activeId = null;
      system.touch({ phase: "cancel", x: -1, y: -1 });
      if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    }
    canvas.removeEventListener("pointerdown", onDown, { capture: true });
    canvas.removeEventListener("pointermove", onMove, { capture: true });
    canvas.removeEventListener("pointerup", finish, { capture: true });
    canvas.removeEventListener("pointercancel", finish, { capture: true });
    canvas.removeEventListener("lostpointercapture", finish, { capture: true });
  };
}
