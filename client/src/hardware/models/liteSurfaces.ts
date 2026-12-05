import { MathUtils } from "three";
import { R } from "../dims";
import type { FaceHeight } from "../geometry";

export { liteInnerTopHeight } from "./liteLidSurface";
export { liteInnerBottomHeight } from "./liteDeck";
export const liteOuterTopHeight: FaceHeight = () => 0;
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
