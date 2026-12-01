import * as THREE from "three";
import { SCREEN_H, SCREEN_W } from "@pictochat/shared";
import type { System } from "../os/System";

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

  function toScreen(clientX: number, clientY: number, requireInside: boolean) {
    const mesh = opts.screen();
    if (!mesh) return null;
    const r = canvas.getBoundingClientRect();
    ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, opts.camera());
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

  function occluded(clientX: number, clientY: number, scene: THREE.Object3D, mesh: THREE.Mesh) {
    const hits = ray.intersectObject(scene, true).filter((h) => h.object.visible);
    return hits.length > 0 && hits[0].object !== mesh;
  }

  const onDown = (e: PointerEvent) => {
    if (activeId !== null || e.button > 0) return;
    const mesh = opts.screen();
    if (!mesh) return;
    const p = toScreen(e.clientX, e.clientY, true);
    if (!p) return;
    let root: THREE.Object3D = mesh;
    while (root.parent) root = root.parent;
    if (occluded(e.clientX, e.clientY, root, mesh)) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    activeId = e.pointerId;
    canvas.setPointerCapture(e.pointerId);
    system.touch({ phase: "down", x: p.x, y: p.y });
  };

  const onMove = (e: PointerEvent) => {
    if (e.pointerId !== activeId) return;
    e.stopImmediatePropagation();
    const events = e.getCoalescedEvents?.() ?? [e];
    for (const ev of events.length ? events : [e]) {
      const p = toScreen(ev.clientX, ev.clientY, false);
      if (p) system.touch({ phase: "move", x: p.x, y: p.y });
    }
  };

  const finish = (e: PointerEvent) => {
    if (e.pointerId !== activeId) return;
    e.stopImmediatePropagation();
    const p = e.type === "pointerup" ? toScreen(e.clientX, e.clientY, false) : null;
    system.touch(p ? { phase: "up", ...p } : { phase: "cancel", x: -1, y: -1 });
    activeId = null;
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
  };

  canvas.addEventListener("pointerdown", onDown, { capture: true });
  canvas.addEventListener("pointermove", onMove, { capture: true });
  canvas.addEventListener("pointerup", finish, { capture: true });
  canvas.addEventListener("pointercancel", finish, { capture: true });
  canvas.addEventListener("lostpointercapture", finish, { capture: true });
  return () => {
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

/** Cancel before the flat view's shared release handler clears its pointer. */
export function attachFlatTouchCancellation(win: Window, system: System) {
  let pointer: { target: HTMLCanvasElement; id: number } | null = null;
  win.addEventListener("pointerdown", (e) => {
    const target = e.target;
    if (!(target instanceof HTMLCanvasElement) || !target.matches(".flat-screen.touch")) return;
    if (target !== pointer?.target) pointer = { target, id: e.pointerId };
  }, true);
  const finish = (e: PointerEvent) => {
    if (pointer?.target !== e.target || pointer.id !== e.pointerId) return;
    pointer = null;
    if (e.type === "pointercancel") system.touch({ phase: "cancel", x: -1, y: -1 });
  };
  win.addEventListener("pointerup", finish, true);
  win.addEventListener("pointercancel", finish, true);
}
