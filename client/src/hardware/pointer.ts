import { useThree } from "@react-three/fiber";
import { useContext, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { MathUtils, Vector3, type PerspectiveCamera } from "three";
import { ModelActive } from "./models/modelActivity";
import type { OrbitControls } from "three-stdlib";
import { duration, prefersReducedMotion, spring, stepSpring } from "../motion/tokens";

type Point = { x: number; y: number };
type Motion = Point & { zoom: number; angle: number };
const still = (): Motion => ({ x: 0, y: 0, zoom: 0, angle: 0 });
const MIN_SPAN = 16;
const SLOP_PX = 1.5;

/**
 * On tablets the first finger often lands on the shell or LCD. The second takes
 * over in capture phase, cancelling the first grab and owning both contacts until
 * they lift. The SELECT + brightness rocker chord keeps its hardware ownership.
 */
export function attachTouchCamera({
  canvas, camera, controls, orbiting, locked, brightnessChord, requestFrame,
}: {
  canvas: HTMLCanvasElement;
  camera: PerspectiveCamera;
  controls: () => OrbitControls | null;
  orbiting: (active: boolean) => void;
  locked: () => boolean;
  brightnessChord: (firstPointer: number, second: PointerEvent) => boolean;
  requestFrame: () => void;
}) {
  const contacts = new Map<number, Point>();
  const spent = new Set<number>();
  let pair: [Point, Point] | undefined;
  let baseline = still();
  let pending = false;
  let lastMotion = still();
  let lastMove = -Infinity;
  let roll = 0;
  const release = { x: 0, v: 0 };
  const offset = new Vector3();
  const pan = new Vector3();
  const up = new Vector3();

  // Work in angle and log-distance so moving one quantity does not affect the
  // others. Read both contacts together once per frame.
  function measure([a, b]: [Point, Point]): Motion {
    const dx = b.x - a.x, dy = b.y - a.y;
    return {
      x: (a.x + b.x) / 2, y: (a.y + b.y) / 2,
      zoom: Math.log(Math.max(MIN_SPAN, Math.hypot(dx, dy))),
      angle: Math.atan2(dy, dx),
    };
  }

  function sample() {
    if (!pair || !pending || locked()) return;
    pending = false;
    const next = measure(pair);
    const dx = next.x - baseline.x, dy = next.y - baseline.y;
    const zoom = baseline.zoom - next.zoom;
    const twist = next.angle - baseline.angle;
    const angle = Math.atan2(Math.sin(twist), Math.cos(twist));
    const motion = still();
    if (Math.hypot(dx, dy) >= SLOP_PX / 2) {
      motion.x = dx;
      motion.y = dy;
      baseline.x = next.x;
      baseline.y = next.y;
    }
    const span = Math.exp(next.zoom);
    if (Math.abs(zoom) * span >= SLOP_PX) {
      motion.zoom = zoom;
      baseline.zoom = next.zoom;
    }
    if (span <= MIN_SPAN || Math.exp(baseline.zoom) <= MIN_SPAN) {
      baseline.angle = next.angle;
    } else if (Math.abs(angle) * span / 2 >= SLOP_PX) {
      motion.angle = angle;
      baseline.angle = next.angle;
    }
    apply(motion);
    if (motion.x || motion.y || motion.angle || motion.zoom) {
      lastMotion = motion;
      lastMove = performance.now();
    }
  }

  function apply({ x, y, zoom, angle }: Motion, amount = 1) {
    const ctl = controls();
    if (!ctl || !(x || y || zoom || angle)) return;
    offset.subVectors(camera.position, ctl.target);
    const distance = offset.length();
    if (!distance) return;
    // Move along the view plane in the same direction as the fingers, accounting
    // for any roll already applied to that plane.
    const unitsPerPixel = 2 * distance * Math.tan(MathUtils.degToRad(camera.getEffectiveFOV()) / 2)
      / Math.max(1, canvas.clientHeight);
    camera.lookAt(ctl.target);
    camera.rotateZ(roll);
    pan.set(1, 0, 0).applyQuaternion(camera.quaternion).multiplyScalar(-x * unitsPerPixel * amount);
    up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    ctl.target.add(pan.addScaledVector(up, y * unitsPerPixel * amount));
    const radius = MathUtils.clamp(distance * Math.exp(zoom * amount * ctl.zoomSpeed), ctl.minDistance, ctl.maxDistance);
    camera.position.copy(ctl.target).addScaledVector(offset, radius / distance);
    // The gesture's angle uses screen coordinates (Y down). Camera roll moves
    // the scene in the opposite direction in camera coordinates (Y up).
    roll = MathUtils.euclideanModulo(roll + angle * amount + Math.PI, 2 * Math.PI) - Math.PI;
  }

  function stopGlide() {
    release.x = release.v = 0;
    lastMove = -Infinity;
  }

  const onDown = (event: PointerEvent) => {
    if (!event.isTrusted) return;
    stopGlide();
    if (event.pointerType !== "touch" || locked()) return;
    if (spent.size || contacts.size >= 2) {
      spent.add(event.pointerId);
      event.stopImmediatePropagation();
      canvas.setPointerCapture(event.pointerId);
      return;
    }
    const first = contacts.keys().next().value;
    const point = { x: event.clientX, y: event.clientY };
    contacts.set(event.pointerId, point);
    if (first === undefined || brightnessChord(first, event)) return;
    event.stopImmediatePropagation();
    event.preventDefault();
    for (const id of contacts.keys()) spent.add(id);
    canvas.dispatchEvent(new PointerEvent("pointercancel", { pointerId: first, pointerType: "touch", bubbles: true }));
    for (const id of spent) canvas.setPointerCapture(id);
    pair = [contacts.get(first)!, point];
    baseline = measure(pair);
    orbiting(true);
  };

  const onMove = (event: PointerEvent) => {
    if (!event.isTrusted) return;
    const contact = contacts.get(event.pointerId);
    if (contact) {
      contact.x = event.clientX;
      contact.y = event.clientY;
    }
    if (!spent.has(event.pointerId)) return;
    event.stopImmediatePropagation();
    if (pair && contact) {
      pending = true;
      requestFrame();
    }
  };

  const onUp = (event: PointerEvent) => {
    if (!event.isTrusted) return;
    const hadContact = contacts.delete(event.pointerId);
    if (!spent.delete(event.pointerId)) return;
    event.stopImmediatePropagation();
    if (!pair || !hadContact) return;
    sample();
    pair = undefined;
    pending = false;
    if (event.type === "pointerup" && !locked() && performance.now() - lastMove < duration.quick) {
      // A small spring tail retains the last direction without coasting past a stop.
      lastMotion.x = MathUtils.clamp(lastMotion.x, -12, 12);
      lastMotion.y = MathUtils.clamp(lastMotion.y, -12, 12);
      lastMotion.zoom = MathUtils.clamp(lastMotion.zoom, -0.04, 0.04);
      lastMotion.angle = MathUtils.clamp(lastMotion.angle, -0.10, 0.10);
      release.x = 0.4;
    }
    orbiting(false);
    requestFrame();
  };

  function clear() {
    pair = undefined;
    pending = false;
    contacts.clear();
    spent.clear();
    stopGlide();
    orbiting(false);
  }
  canvas.addEventListener("pointerdown", onDown, true);
  canvas.addEventListener("pointermove", onMove, true);
  canvas.addEventListener("pointerup", onUp, true);
  canvas.addEventListener("pointercancel", onUp, true);
  canvas.addEventListener("lostpointercapture", onUp, true);
  window.addEventListener("blur", clear);
  return {
    stopGlide,
    step(dt: number, focusBlend: number) {
      sample();
      if (locked() || prefersReducedMotion() || focusBlend) stopGlide();
      if (release.x) {
        const before = release.x;
        stepSpring(release, 0, spring.camera, dt);
        apply(lastMotion, before - release.x);
        if (release.x) requestFrame();
      }
      roll = Math.abs(roll) < 0.0001 && focusBlend ? 0 : roll * (1 - focusBlend);
      const target = controls()?.target;
      if (target) {
        camera.lookAt(target);
        camera.rotateZ(roll);
        camera.updateMatrixWorld();
      }
      return roll;
    },
    dispose() {
      canvas.removeEventListener("pointerdown", onDown, true);
      canvas.removeEventListener("pointermove", onMove, true);
      canvas.removeEventListener("pointerup", onUp, true);
      canvas.removeEventListener("pointercancel", onUp, true);
      canvas.removeEventListener("lostpointercapture", onUp, true);
      window.removeEventListener("blur", clear);
      for (const id of spent) {
        if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
      }
      clear();
    },
  };
}

/** Keep drags and button holds tracking off-canvas, and release them on model swap. */
export function usePointerTracking() {
  const shown = useContext(ModelActive);
  const active = useRef(new Map<number, () => void>());
  useLayoutEffect(() => () => {
    for (const cancel of active.current.values()) cancel();
  }, [shown]);

  return (pointerId: number, move: (e: PointerEvent) => void, end: (e?: PointerEvent) => void) => {
    active.current.get(pointerId)?.();
    const finish = (event?: PointerEvent) => {
      active.current.delete(pointerId);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onEnd);
      window.removeEventListener("pointercancel", onEnd);
      window.removeEventListener("blur", cancel);
      end(event);
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerId === pointerId) move(e);
    };
    const onEnd = (e: PointerEvent) => {
      if (e.pointerId === pointerId) finish(e.type === "pointerup" ? e : undefined);
    };
    const cancel = () => finish();
    active.current.set(pointerId, cancel);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onEnd);
    window.addEventListener("pointercancel", onEnd);
    window.addEventListener("blur", cancel);
  };
}

export function usePointerTools() {
  const get = useThree((s) => s.get);
  const tmp = useMemo(() => new THREE.Vector3(), []);
  return useMemo(
    () => ({
      /** Pointer → NDC. */
      ndc(e: { clientX: number; clientY: number }) {
        const r = get().gl.domElement.getBoundingClientRect();
        return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      },
      project(world: THREE.Vector3) {
        tmp.copy(world).project(get().camera);
        return new THREE.Vector2(tmp.x, tmp.y);
      },
      raycaster(ndc: THREE.Vector2) {
        const rc = new THREE.Raycaster();
        rc.setFromCamera(ndc, get().camera);
        return rc;
      },
      aspect() {
        const s = get().size;
        return s.width / Math.max(1, s.height);
      },
    }),
    [get, tmp],
  );
}

/**
 * Find the parameter value v ∈ [lo, hi] whose 3D point (pointAt(v)) projects closest to the pointer.
 * Robust from any camera angle, unlike mapping raw pixel deltas.
 */
export function solveParam(
  tools: ReturnType<typeof usePointerTools>,
  pointer: THREE.Vector2,
  pointAt: (v: number) => THREE.Vector3,
  lo: number,
  hi: number,
) {
  const a = tools.aspect();
  let best = lo;
  let bestD = Infinity;
  const steps = 64;
  for (let i = 0; i <= steps; i++) {
    const v = lo + ((hi - lo) * i) / steps;
    const p = tools.project(pointAt(v));
    const d = ((p.x - pointer.x) * a) ** 2 + (p.y - pointer.y) ** 2;
    if (d < bestD) {
      bestD = d;
      best = v;
    }
  }
  return best;
}

