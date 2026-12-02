import { DEPTH, FRONT, R, W } from "../dims";
import { profiledSlab, type FaceHeight } from "../geometry";
import { DS_DIMENSIONS, DSI_DIMENSIONS, DSI_XL_DIMENSIONS, type ClamshellDimensions } from "./dimensions";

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
const dsFront = DS_DIMENSIONS.depth - DS_DIMENSIONS.hingeRadius;
const dsLidDish = curvedFace(DS_DIMENSIONS.width - 0.1, 0, dsFront, -0.075, 0.38);

export const dsInnerTopHeight = flat;
export const dsInnerBottomHeight = curvedFace(DS_DIMENSIONS.width, -DS_DIMENSIONS.hingeRadius, dsFront, 0.065);
export const dsOuterTopHeight: FaceHeight = (x, z) => {
  // Blend the existing centre panel into the outer moulding.
  const smoothEdge = (distance: number) => {
    const t = Math.max(0, Math.min(1, distance / 0.6));
    return t * t * (3 - 2 * t);
  };
  const panel = smoothEdge(3.2 - Math.abs(x)) * smoothEdge((dsFront - 0.6) / 2 - Math.abs(z - dsFront / 2 - 0.05));
  return dsLidDish(x, z) * (1 - 0.24 * panel);
};
export const dsOuterBottomHeight = flat;

export const liteInnerTopHeight = curvedFace(W, LITE_LID_REAR, FRONT, -0.06);
export const liteInnerBottomHeight = curvedFace(W, -R, FRONT, -0.075);
export const liteOuterTopHeight = flat;
export const liteOuterBottomHeight = flat;

function dsiInnerTop(dims: ClamshellDimensions, height: number) {
  return curvedFace(dims.width, dims.hingeRadius * 0.75, dims.depth - dims.hingeRadius, height);
}

function dsiInnerBottom(dims: ClamshellDimensions, height: number) {
  return curvedFace(dims.width, -dims.hingeRadius, dims.depth - dims.hingeRadius, height);
}

export const dsiInnerTopHeight = dsiInnerTop(DSI_DIMENSIONS, -0.05);
export const dsiInnerBottomHeight = dsiInnerBottom(DSI_DIMENSIONS, -0.06);
export const dsiOuterTopHeight = flat;
export const dsiOuterBottomHeight = flat;

export const dsiXLInnerTopHeight = dsiInnerTop(DSI_XL_DIMENSIONS, -0.065);
export const dsiXLInnerBottomHeight = dsiInnerBottom(DSI_XL_DIMENSIONS, -0.075);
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
