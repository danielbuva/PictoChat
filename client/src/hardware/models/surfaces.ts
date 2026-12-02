import { MathUtils } from "three";
import { R } from "../dims";
import { profiledSlab, type FaceHeight } from "../geometry";
import { DSI_XL_DIMENSIONS, type ClamshellDimensions } from "./dimensions";
export { dsInnerBottomHeight } from "./originalDSDeck";

// Face hooks take centimetres from the hinge in closed-pose local coordinates
// (+Z toward the front). Positive offsets point out of the named face, so the
// lid inside and the base underside extend toward -Y when closed.
export const PARTING_BEVEL = 0.02;
export const LITE_LID_REAR = R * 0.75;

function curvedFace(width: number, rear: number, front: number, height: number, margin = 0.22): FaceHeight {
  const centre = (rear + front) / 2;
  const falloff = (distance: number) => Math.max(0, 1 - distance ** 2) ** 2;
  return (x, z) => height * falloff(x / (width / 2 - margin)) * falloff((z - centre) / ((front - rear) / 2 - margin));
}

const flat: FaceHeight = () => 0;
export { dsInnerTopHeight, dsOuterTopHeight } from "./originalDSLid";

/** Outward offset of the original DS pan, measured from the center land. */
export const dsOuterBottomHeight: FaceHeight = (x, z) => {
  const side = Math.abs(x);
  const past = (value: number) => Math.max(0, value);
  const shoulder = 0.0018 * side ** 2 + 0.0146 * past(side - 4.3) ** 2
    + 0.469 * past(side - 6.20) ** 2 + 0.155 * past(side - 6.45) ** 3
    + 3.83 * past(side - 6.98) ** 3;
  const frontZ = z - 0.060 * Math.min(1, past(side - 5.1) / 1.55);
  const front = 0.75 * past(frontZ - 6.49) ** 2 + 0.72 * past(frontZ - 6.76) ** 2;
  const smooth = (t: number) => {
    t = Math.min(1, Math.max(0, t));
    return t * t * (3 - 2 * t);
  };
  // The short flat lands flanking Slot-2 interrupt the front roll.
  const land = smooth((side - 2.95) / 0.16) * (1 - smooth((side - 5.54) / 0.22));
  const chin = front - land * past(front - 0.306);
  const rear = smooth((side - 3.75) / 0.48) * 0.84 * past(0.014 - z) ** 2;
  const drop = shoulder + chin + rear + 0.00057 * x * (z - 3.35);
  // The swept silver deck bounds the height available to the lower molding.
  return drop < 0.752 ? (drop === 0 ? 0 : -drop) : -0.752 - 0.044 * (1 - Math.exp(-(drop - 0.752) / 0.044));
};

export { liteInnerTopHeight } from "./liteLidSurface";
export { liteInnerBottomHeight } from "./liteDeck";
export const liteOuterTopHeight = flat;
// Additional inward sweep beyond the narrow local chamfer on the Lite moldings.
function roundDrop(inset: number, width: number, depth: number) {
  const t = Math.max(0, Math.min(1, 1 - inset / width));
  return depth * (1 - Math.sqrt(1 - t * t));
}

export const liteOuterBottomHeight: FaceHeight = (x, z) => {
  const side = 6.611 - Math.abs(x);
  const front = 6.875 - z;
  const rear = z + R;
  const sideBevel = roundDrop(side, 0.187, 0.128);
  const along = MathUtils.smoothstep(z, 2.20, 6.35);
  const batterySide = MathUtils.smoothstep(-x, 5.9, 6.12);
  const sideWidth = 0.455 - batterySide * (0.027 + 0.025 * along);
  const sideDepth = 0.470 - batterySide * (0.031 + 0.034 * along);
  const sideRoll = (roundDrop(side, sideWidth, sideDepth) - sideBevel) / (1 - sideBevel / 0.695);
  const frontBevel = roundDrop(front, 0.187, 0.128);
  const frontRoll = (roundDrop(front, 0.46, 0.485) - frontBevel) / (1 - frontBevel / 0.695);
  const rearBevel = roundDrop(rear, 0.12, 0.12);
  const rearRoll = (roundDrop(rear, 0.454, 0.425) - rearBevel) / (1 - rearBevel / 0.695);
  // The cartridge filler has a narrow leading bevel of its own.
  const wing = MathUtils.smoothstep(Math.abs(x - 0.06), 2.50, 3.22);
  const band = (1 - MathUtils.smoothstep(Math.abs(x), 4.52, 4.62))
    * MathUtils.smoothstep(Math.abs(Math.abs(x) - 3.50), 0.25, 0.31);
  const rearJoint = (0.005 + 0.021 * (1 - MathUtils.smoothstep(Math.abs(x), 4.54, 4.62)) + 0.046 * band)
    * Math.exp(-(((z - 0.378) / 0.083) ** 2));
  // The narrow land outside the battery bay stands proud of the broad flat.
  const leftLand = 0.045 - 0.021 * MathUtils.smoothstep(-x, 6.24, 6.45);
  const land = leftLand * MathUtils.smoothstep(-x, 2.35, 6.10)
    + 0.010 * MathUtils.smoothstep(x, 5.9, 6.15);
  const frontLand = 0.017 * (1 - MathUtils.smoothstep(Math.abs(x), 2.35, 6.0))
    * MathUtils.smoothstep(z, 5.72, 6.38);
  const rearLand = 0.013 * (1 - MathUtils.smoothstep(z, 0.40, 0.78));
  // A shallow radiused bed locates the serial label between the bay and Slot-2.
  const labelX = Math.abs(x) - 1.90, labelZ = Math.abs(z - 5.34) - 0.27;
  const labelEdge = Math.hypot(Math.max(0, labelX), Math.max(0, labelZ)) + Math.min(0, Math.max(labelX, labelZ));
  const labelBed = 0.024 * (1 - MathUtils.smoothstep(labelEdge, 0.025, 0.085));
  return land + frontLand + rearLand - labelBed - sideRoll - wing * frontRoll - rearRoll - rearJoint;
};

function dsiInnerBottom(dims: ClamshellDimensions, height: number) {
  return curvedFace(dims.width, -dims.hingeRadius, dims.depth - dims.hingeRadius, height);
}

export const dsiInnerTopHeight = flat;
export const dsiInnerBottomHeight = flat;
export const dsiOuterTopHeight = flat;
export const dsiOuterBottomHeight = flat;

export { xlLidHeight as dsiXLInnerTopHeight } from "./dsiXLLid";
export const dsiXLInnerBottomHeight = dsiInnerBottom(DSI_XL_DIMENSIONS, -0.018);
export const dsiXLOuterTopHeight = flat;
export const dsiXLOuterBottomHeight = flat;

/** Keep the LCD flat and extend its moulded support down into the curved shell. */
export function screenSeat(surface: FaceHeight, w: number, d: number, radius: number, x: number, z: number) {
  let min = Infinity;
  let max = -Infinity;
  for (let row = 0; row <= 8; row++) {
    for (let column = 0; column <= 8; column++) {
      const y = surface(x + w * (column / 8 - 0.5), z + d * (row / 8 - 0.5));
      min = Math.min(min, y);
      max = Math.max(max, y);
    }
  }
  return {
    geometry: profiledSlab({ w, d, t: 0.08 + max - min, rRear: radius, rFront: radius, bevelBottom: 0.02, bevelTop: 0.03 }),
    supportY: (min + max) / 2 - 0.03,
    screenY: max + 0.012,
  };
}
