import { expect, it } from "vitest";
import { DSI_XL_DIMENSIONS } from "../../../client/src/hardware/models/dimensions";
import { dsiXLPanPart, XL_STYLUS_TRAVEL } from "../../../client/src/hardware/models/dsiXLUnderside";

it.each([false, true])("fits the 96 mm UTL-004 along the XL right side (preview %s)", preview => {
  const { grip, shaft } = dsiXLPanPart.create(preview);
  grip.computeBoundingBox();
  shaft.computeBoundingBox();
  const cap = grip.boundingBox!.max.x;
  const tip = shaft.boundingBox!.min.x;
  const side = DSI_XL_DIMENSIONS.width / 2;
  expect(cap).toBeCloseTo(side, 5);
  expect(cap - tip).toBeCloseTo(9.6, 5);
  expect(tip + XL_STYLUS_TRAVEL - side).toBeCloseTo(0.12, 5);
});
