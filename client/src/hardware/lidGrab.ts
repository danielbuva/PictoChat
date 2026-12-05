import type { ThreeEvent } from "@react-three/fiber";
import { MathUtils, type Group } from "three";
import type { ConsoleModelProps } from "./types";

interface LidGrip {
  body: Group | null;
  shell: Group | null;
  screenTop: number;
}
type FollowPointer = (pointerId: number, move: (event: PointerEvent) => void, end: (event?: PointerEvent) => void) => void;
export type LidDrag = (value: number, velocity: number, phase: "move" | "release" | "cancel") => void;

export function grabLid(
  event: ThreeEvent<PointerEvent>,
  { body, shell, screenTop }: LidGrip,
  follow: FollowPointer,
  { lid, onGrab, onLidDrag, onLidTap }: Pick<ConsoleModelProps, "lid" | "onGrab" | "onLidDrag" | "onLidTap">,
) {
  if (event.button > 0 || !shell || !body) return;
  const start = lid.current;
  const closed = start < 0.1;
  // The inner shell's front face points toward negative local Y.
  if (!closed && (!event.face || event.face.normal.y > -0.55 || shell.worldToLocal(event.point.clone()).z < screenTop)) return;
  event.stopPropagation();
  const view = body.worldToLocal(event.camera.getWorldPosition(event.point.clone()));
  // Keep the drag axis fixed from the moment the bezel is grabbed.
  const side = Math.abs(view.x) > 0.84 * Math.abs(view.z);
  const travel = 0.68 * Math.max(400, innerHeight);
  let value: number | undefined;
  let velocity = 0;
  let lastDistance = 0;
  let lastTime = event.nativeEvent.timeStamp;

  onGrab?.(true);
  follow(event.pointerId, (move) => {
    const distance = side ? (move.clientX - event.clientX) * Math.sign(view.x) : event.clientY - move.clientY;
    if (value === undefined && Math.abs(distance) < 4) return;
    // Measure the incoming speed before clamping travel at the mechanical stop.
    const rate = 1000 / Math.max(12, move.timeStamp - lastTime);
    const incoming = MathUtils.clamp((distance - lastDistance) / travel * rate, -5, 5);
    const next = MathUtils.clamp(start + distance / travel, 0, 1);
    velocity = MathUtils.clamp((next - (value ?? start)) * rate, -5, 5);
    value = next;
    lastDistance = distance;
    lastTime = move.timeStamp;
    onLidDrag(value, incoming, "move");
  }, (release) => {
    onGrab?.(false);
    if (value !== undefined) {
      if (release) onLidDrag(value, velocity * Math.exp(Math.min(0, lastTime - release.timeStamp) / 60), "release");
      else onLidDrag(value, 0, "cancel");
    } else if (release && closed && Math.hypot(release.clientX - event.clientX, release.clientY - event.clientY) < 5) {
      onLidTap();
    }
  });
}

export function willLidOpen(value: number, velocity: number) {
  return value + velocity * 0.15 > 0.5;
}
