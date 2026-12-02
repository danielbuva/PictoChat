import { MathUtils } from "three";

// The liner nests inside the painted outer cover. Dimensions are in the
// closed lid frame, with the hinge at Z = 0.
export const LITE_LINER_WIDTH = 13.09;
export const LITE_LINER_FRONT = 6.865;
export const LITE_LINER_CORNER = 0.38;
export const LITE_LCD_SEAT = { x: -0.001, z: 3.541, width: 6.890, depth: 5.354, radius: 0.122, yaw: 0.001 };

// Distance to the three raised edges. The hinge edge flows into the barrel.
export function liteLinerInset(x: number, z: number) {
  const dx = Math.abs(x) - LITE_LINER_WIDTH / 2 + LITE_LINER_CORNER;
  const dz = z - LITE_LINER_FRONT + LITE_LINER_CORNER;
  return LITE_LINER_CORNER - Math.hypot(Math.max(dx, 0), Math.max(dz, 0))
    - Math.min(Math.max(dx, dz), 0);
}

export function liteInnerTopHeight(x: number, z: number) {
  const side = Math.abs(x);
  const along = MathUtils.smoothstep(z, 0.55, 6.40);
  const wing = -0.260 + 0.007 * along + (0.021 - 0.007 * along) * MathUtils.smoothstep(side, 1.8, 3.6)
    + (0.035 - 0.022 * along) * MathUtils.smoothstep(side, 3.44, 6.08);
  // The fitted LCD rests on a planar seat. Its perimeter meets the dished liner.
  const seatEdge = Math.max(Math.abs(x - LITE_LCD_SEAT.x) - LITE_LCD_SEAT.width / 2,
    Math.abs(z - LITE_LCD_SEAT.z) - LITE_LCD_SEAT.depth / 2);
  const field = MathUtils.lerp(-0.246, wing, MathUtils.smoothstep(seatEdge, -0.035, 0));
  const inset = liteLinerInset(x, z);
  const front = MathUtils.smoothstep(z - LITE_LINER_FRONT - side + LITE_LINER_WIDTH / 2, -0.18, 0.18);
  const crest = 0.045 + 0.008 * front;
  const run = MathUtils.lerp(0.377, 0.39, front);
  const rise = MathUtils.clamp(1 - (inset - crest) / run, 0, 1);
  const roll = MathUtils.smoothstep(inset, 0.005, crest);
  const rimHeight = 0.211 + 0.010 * (1 - front) * (1 - along);
  return field + rimHeight * rise ** 2 - 0.015 * (1 - roll);
}
