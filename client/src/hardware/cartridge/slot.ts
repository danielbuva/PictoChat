import { Matrix4, Quaternion, Vector3, MathUtils } from "three";
import type { CartridgeSlotGeometry } from "../types";

/** Card-local +Y points to the grip, +Z to the label. Dimensions are cm. */
export const CARD_WIDTH = 3.5;
export const CARD_HEIGHT = 3.3;
export const CARD_THICKNESS = 0.38;

export const SNAP_RADIUS = 0.68;
export const SNAP_ANGLE = MathUtils.degToRad(28);
export const GUIDE_RADIUS = 2.0;

export interface CardTransform {
  position: Vector3;
  rotation: Quaternion;
}

export interface SlotFrame {
  mouth: Vector3;
  inward: Vector3;
  rotation: Quaternion;
  depth: number;
  release: "pull" | "push";
}

/** Push-latch release timing (seconds) and how far the spring pops the card out (cm). */
export const PUSH_EJECT_SECONDS = 0.9;
export const PUSH_POP = 0.95;
const PUSH_IN = 0.12;

/**
 * Card travel while a push-latch slot releases it, for normalised time 0..1:
 * press in past the latch, spring out with a little overshoot, rest popped
 * out, then the hand slides it clear (to `clear`).
 */
export function pushEjectTravel(progress: number, depth: number, clear: number) {
  const t = MathUtils.clamp(progress, 0, 1);
  const popped = depth - PUSH_POP;
  if (t < 0.14) return depth + PUSH_IN * MathUtils.smoothstep(t / 0.14, 0, 1);
  if (t < 0.42) {
    const s = (t - 0.14) / 0.28;
    // Damped spring from "pressed in" to "popped".
    const start = depth + PUSH_IN;
    return popped + (start - popped) * Math.exp(-5 * s) * Math.cos(1.6 * Math.PI * s) * (1 - s ** 4);
  }
  if (t < 0.58) return popped;
  return MathUtils.lerp(popped, clear, MathUtils.smoothstep((t - 0.58) / 0.42, 0, 1) ** 1.4);
}

export function slotFrame(slot: CartridgeSlotGeometry, world?: Matrix4): SlotFrame {
  const mouth = new Vector3(...slot.position);
  const inward = new Vector3(...slot.inward);
  const face = new Vector3(...slot.labelNormal);
  if (world) {
    mouth.applyMatrix4(world);
    inward.transformDirection(world);
    face.transformDirection(world);
  }
  const up = inward.clone().negate();
  const right = up.clone().cross(face);
  const rotation = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(right, up, face));
  return { mouth, inward, rotation, depth: slot.depth, release: slot.release ?? "pull" };
}

export function cardAtSlot(slot: SlotFrame, travel: number): CardTransform {
  return {
    position: slot.mouth.clone().addScaledVector(slot.inward, travel - CARD_HEIGHT / 2),
    rotation: slot.rotation,
  };
}

/** Compare to the mouth pose and reject approaches originating inside the shell. */
export function findSlotSnap(card: CardTransform, slot: SlotFrame) {
  const entry = cardAtSlot(slot, 0);
  const offset = card.position.clone().sub(entry.position);
  const distance = offset.length();
  const angle = card.rotation.angleTo(entry.rotation);
  const aligned = distance <= SNAP_RADIUS && angle <= SNAP_ANGLE && offset.dot(slot.inward) <= 0.24;
  return { distance, angle, nearby: distance <= GUIDE_RADIUS, snapped: aligned ? entry : null };
}

/** Slide into the rails, slow against the detent, and settle with a short spring. */
export function insertionTravel(progress: number, depth: number) {
  const t = MathUtils.clamp(progress, 0, 1);
  const detent = Math.min(0.28, depth * 0.12);
  if (t < 0.7) return (depth - detent * 1.3) * (1 - (1 - t / 0.7) ** 2);
  if (t < 0.85) return depth - detent * MathUtils.lerp(1.3, 1, (t - 0.7) / 0.15);
  if (t === 1) return depth;
  const spring = (t - 0.85) / 0.15;
  return depth - detent * Math.exp(-4.8 * spring) * Math.cos(2 * Math.PI * spring);
}
