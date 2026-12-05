import type { FaceHeight } from "../geometry";
import { DSI_XL_DIMENSIONS, type ClamshellDimensions } from "./dimensions";

function curvedFace(width: number, rear: number, front: number, height: number, margin = 0.22): FaceHeight {
  const centre = (rear + front) / 2;
  const falloff = (distance: number) => Math.max(0, 1 - distance ** 2) ** 2;
  return (x, z) => height * falloff(x / (width / 2 - margin)) * falloff((z - centre) / ((front - rear) / 2 - margin));
}

function dsiInnerBottom(dims: ClamshellDimensions, height: number) {
  return curvedFace(dims.width, -dims.hingeRadius, dims.depth - dims.hingeRadius, height);
}

export { xlLidHeight as dsiXLInnerTopHeight } from "./dsiXLLid";
export const dsiXLInnerBottomHeight = dsiInnerBottom(DSI_XL_DIMENSIONS, -0.018);
export const dsiXLOuterTopHeight: FaceHeight = () => 0;
export const dsiXLOuterBottomHeight: FaceHeight = () => 0;
