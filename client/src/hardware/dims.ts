import * as THREE from "three";

/**
 * DS Lite–like dimensions in centimetres (closed: 13.3 × 7.39 × 2.15).
 * Origin is the hinge axis. Closed, the lid occupies y ∈ [-R, R] and the base
 * sits directly below it; both halves extend toward +Z (the front).
 */
export const W = 13.3;
export const DEPTH = 7.39;
export const TL = 0.98; // lid thickness
export const TB = 1.17; // base thickness
export const R = TL / 2; // hinge radius: the lid's rear edge is a barrel around the axis
export const FRONT = DEPTH - R; // z of the front faces
export const BASE_TOP = -R;
export const BASE_BOTTOM = -R - TB;
export const LID_D = FRONT; // lid body spans z ∈ [0, FRONT] in lid space

export const SCREEN_W = 6.144; // 256 pixels at the published 0.24 mm pitch
export const SCREEN_H = SCREEN_W * (192 / 256);
export const SCREEN_Z = 3.6; // centre of both screens from the hinge (in each half's own frame)
export const MAX_OPEN = THREE.MathUtils.degToRad(155);

/** Corner points of the console at its open detent or with the lid closed. */
export function liteConsolePoints(lidOpen: boolean): THREE.Vector3[] {
  const pts: THREE.Vector3[] = [];
  const angle = lidOpen ? -MAX_OPEN : 0;
  const axis = new THREE.Vector3(1, 0, 0);
  for (const x of [-W / 2, W / 2]) {
    for (const y of [BASE_BOTTOM, BASE_TOP]) for (const z of [-R, FRONT]) pts.push(new THREE.Vector3(x, y, z));
    for (const y of [-R, R])
      for (const z of [0, LID_D]) pts.push(new THREE.Vector3(x, y, z).applyAxisAngle(axis, angle));
  }
  return pts;
}
