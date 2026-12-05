import { Quaternion, Raycaster, Vector2, Vector3, type BufferGeometry, type Camera, type Intersection, type Mesh, type Object3D } from "three";
import { duration, ease, prefersReducedMotion } from "../motion/tokens";

/** Keep pointer coordinates and the short tap cycle outside React's render loop. */
export function createStylusPointer(canvas: HTMLCanvasElement, requestFrame: () => void) {
  const ndc = new Vector2();
  let pressedAt = -Infinity;
  let pressDepth = 0;
  let over = false;
  let contact: number | undefined;
  let touch = false;
  let followsPointer = false;
  let originalCursor: string | undefined;

  function track(event: PointerEvent) {
    const rect = canvas.getBoundingClientRect();
    ndc.set(2 * (event.clientX - rect.left) / rect.width - 1, 1 - 2 * (event.clientY - rect.top) / rect.height);
    over = true;
    if (followsPointer) requestFrame();
  }

  function onMove(event: PointerEvent) {
    if (event.pointerType === "mouse" && contact === undefined) {
      touch = false;
      track(event);
    } else if (event.pointerId === contact) track(event);
  }

  function depthAt(now: number) {
    if (prefersReducedMotion()) return 0;
    const elapsed = now - pressedAt;
    if (elapsed < duration.instant) return pressDepth + (1 - pressDepth) * ease.in(elapsed / duration.instant);
    return 1 - ease.out((elapsed - duration.instant) / (duration.instant * 2));
  }

  function onDown(event: PointerEvent) {
    if (event.button !== 0 || (contact !== undefined && event.pointerId !== contact)) return;
    touch = event.pointerType !== "mouse";
    if (touch) contact = event.pointerId;
    track(event);
    const now = performance.now();
    pressDepth = depthAt(now);
    pressedAt = now;
  }

  function onUp(event: PointerEvent) {
    if (event.pointerId !== contact) return;
    contact = undefined;
    if (event.type !== "pointerup") clear();
    requestFrame();
  }

  function clear() {
    over = false;
    contact = undefined;
    pressedAt = -Infinity;
    requestFrame();
  }

  function onLeave(event: PointerEvent) {
    if (event.pointerType === "mouse") clear();
  }

  function setCursor(cursor: "none" | "grab" | "") {
    if (cursor) {
      originalCursor ??= canvas.style.cursor;
      if (canvas.style.cursor !== cursor) canvas.style.cursor = cursor;
    } else if (originalCursor !== undefined) {
      canvas.style.cursor = originalCursor;
      originalCursor = undefined;
    }
  }

  return {
    ndc,
    setCursor,
    following(value: boolean) { followsPointer = value; },
    get free() { return followsPointer; },
    sample(now: number) {
      const tapping = !prefersReducedMotion() && now - pressedAt < duration.instant * 3;
      if (tapping) requestFrame();
      return {
        visible: over && (!touch || contact !== undefined || tapping),
        mouse: !touch,
        dip: tapping ? depthAt(now) : 0,
      };
    },
    attach() {
      canvas.addEventListener("pointermove", onMove, true);
      canvas.addEventListener("pointerdown", onDown, true);
      canvas.addEventListener("pointerleave", onLeave);
      window.addEventListener("pointerup", onUp, true);
      window.addEventListener("pointercancel", onUp, true);
      window.addEventListener("blur", clear);
      return () => {
        canvas.removeEventListener("pointermove", onMove, true);
        canvas.removeEventListener("pointerdown", onDown, true);
        canvas.removeEventListener("pointerleave", onLeave);
        window.removeEventListener("pointerup", onUp, true);
        window.removeEventListener("pointercancel", onUp, true);
        window.removeEventListener("blur", clear);
        clear();
        setCursor("");
      };
    },
  };
}

export type StylusPointer = ReturnType<typeof createStylusPointer>;

export function stylusHitExposed(hits: readonly Intersection[], distance: number, slot: Object3D, stylus: Object3D, silo: Object3D | null) {
  const front = hits.find(({ object }) => object.visible && object.parent !== stylus && object !== silo);
  if (!front) return true;
  // The Lite puts both controls on the same sidewall. Prefer an exposed power
  // switch even when a ray passes through the projecting grip or silo first.
  if (front.object.parent === slot && front.object.userData.control === "power") return false;
  return front.distance >= distance - 0.001;
}

/** The existing tapered shafts all point down their local negative X axes. */
export function stylusTip(shaft: BufferGeometry) {
  const vertices = shaft.attributes.position;
  let tip = 0;
  for (let i = 1; i < vertices.count; i++) {
    if (vertices.getX(i) < vertices.getX(tip)) tip = i;
  }
  return new Vector3().fromBufferAttribute(vertices, tip);
}

export function positionStylus() {
  const ray = new Raycaster();
  const hits: Intersection[] = [];
  const point = new Vector3(), direction = new Vector3(), forward = new Vector3();
  const parentRotation = new Quaternion();
  const axis = new Vector3(1, 0, 0);
  return (pen: Object3D, parent: Object3D, camera: Camera, ndc: Vector2, tip: Vector3, dip: number, lcd: Mesh | null) => {
    // The tip stays on the pointer ray, with depth from the LCD on contact.
    ray.setFromCamera(ndc, camera);
    if (lcd) {
      lcd.updateWorldMatrix(true, false);
      ray.intersectObject(lcd, false, hits);
    }
    if (hits.length) point.copy(hits[0].point).addScaledVector(ray.ray.direction, -0.18 * (1 - dip));
    else {
      parent.getWorldPosition(point);
      camera.getWorldDirection(forward);
      const depth = 0.76 * forward.dot(point.sub(camera.position)) / forward.dot(ray.ray.direction);
      ray.ray.at(depth + 0.18 * dip, point);
    }
    hits.length = 0;
    // Raise the hand end toward the viewer along the same ray so the projected
    // shape keeps its diagonal even towards the edges of the canvas.
    direction.set(0.59, -0.40 + 0.12 * dip, 0).applyQuaternion(camera.quaternion)
      .addScaledVector(ray.ray.direction, -0.72).normalize();
    parent.getWorldQuaternion(parentRotation).invert();
    pen.quaternion.setFromUnitVectors(axis, direction.applyQuaternion(parentRotation));
    pen.position.copy(tip).multiply(pen.scale).applyQuaternion(pen.quaternion).negate().add(parent.worldToLocal(point));
  };
}
