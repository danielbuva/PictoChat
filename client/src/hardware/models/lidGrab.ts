import type { ThreeEvent } from "@react-three/fiber";
import type { RefObject } from "react";
import { MathUtils, Matrix3, PerspectiveCamera, Vector3, type Group } from "three";
import type { ConsoleModelProps } from "../types";
import { usePointerTracking } from "./parts";

export function useLidGrab(
  base: RefObject<Group | null>,
  lid: RefObject<Group | null>,
  controls: RefObject<ConsoleModelProps>,
  screenTop: number,
  maxAngle: number,
) {
  const follow = usePointerTracking();

  return (event: ThreeEvent<PointerEvent>) => {
    const shell = lid.current;
    const body = base.current;
    if (event.button > 0 || !shell || !body || !(event.camera instanceof PerspectiveCamera)) return;
    const start = controls.current.lid.current;
    const closed = start < 0.1;
    const point = shell.worldToLocal(event.point.clone());
    if (!closed) {
      if (point.z < screenTop || !event.face) return;
      const normal = event.face.normal.clone().applyNormalMatrix(new Matrix3().getNormalMatrix(event.object.matrixWorld));
      const front = new Vector3(0, -1, 0).transformDirection(shell.matrixWorld);
      if (normal.dot(front) < 0.55) return;
    }
    event.stopPropagation();
    const camera = event.camera;
    const eye = camera.getWorldPosition(new Vector3());
    const view = body.worldToLocal(eye.clone());
    const side = MathUtils.smoothstep(Math.atan2(Math.abs(view.x), Math.abs(view.z)), Math.PI / 6, Math.PI / 3);
    const horizontal = side * Math.sign(view.x);
    const vertical = side - 1;
    const height = (event.nativeEvent.target as HTMLElement | null)?.clientHeight || window.innerHeight;
    const pixelsPerUnit = height / (2 * eye.distanceTo(event.point) * Math.tan(MathUtils.degToRad(camera.getEffectiveFOV()) / 2));
    const travel = MathUtils.clamp(pixelsPerUnit * Math.hypot(point.y, point.z) * maxAngle, height * 0.36, height * 0.72);
    let value = start;
    let velocity = 0;
    let lastTime = event.nativeEvent.timeStamp;
    let dragging = false;

    controls.current.onGrab?.(true);
    follow(event.pointerId, (move) => {
      const dx = move.clientX - event.clientX;
      const dy = move.clientY - event.clientY;
      const distance = dx * horizontal + dy * vertical;
      if (!dragging) {
        if (Math.abs(distance) < 4) return;
        dragging = true;
        controls.current.onLidDrag?.("start", value);
      }
      const next = MathUtils.clamp(start + distance / travel, 0, 1);
      const elapsed = Math.max(8, move.timeStamp - lastTime);
      const speed = MathUtils.clamp((next - value) * 1000 / elapsed, -5, 5);
      velocity = MathUtils.lerp(velocity, speed, 1 - Math.exp(-elapsed / 20));
      value = next;
      lastTime = move.timeStamp;
      controls.current.onLidDrag?.("move", value);
    }, (release) => {
      controls.current.onGrab?.(false);
      if (!release) {
        if (dragging) controls.current.onLidDrag?.("cancel", value);
      } else if (dragging) {
        const age = Math.max(0, release.timeStamp - lastTime);
        controls.current.onLidDrag?.("end", value, velocity * Math.exp(-age / 60));
      } else if (closed && Math.hypot(release.clientX - event.clientX, release.clientY - event.clientY) < 5) {
        controls.current.onLidToggle();
      }
    });
  };
}
