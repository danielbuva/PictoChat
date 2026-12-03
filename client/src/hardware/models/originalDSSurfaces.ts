import { DS_DIMENSIONS } from "./dimensions";
import type { FaceHeight } from "../geometry";
export { dsInnerBottomHeight } from "./originalDSDeck";
export { dsInnerTopHeight, dsOuterTopHeight } from "./originalDSLid";

/** Outward offset of the original DS pan, measured from the center land. */
export const dsOuterBottomHeight: FaceHeight = (x, z) => {
  const side = Math.abs(x);
  const past = (value: number) => Math.max(0, value);
  const shoulder = 0.0018 * side ** 2 + 0.0146 * past(side - 4.3) ** 2
    + 0.469 * past(side - 6.20) ** 2 + 0.155 * past(side - 6.45) ** 3
    + 3.83 * past(side - 6.98) ** 3;
  const fromFront = z - (DS_DIMENSIONS.depth - DS_DIMENSIONS.hingeRadius) - 0.060 * Math.min(1, past(side - 5.1) / 1.55);
  const front = 0.75 * past(fromFront + 0.80) ** 2 + 0.72 * past(fromFront + 0.53) ** 2;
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
