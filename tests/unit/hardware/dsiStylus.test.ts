import { expect, it } from "vitest";
import { DSI_STYLUS_TRAVEL, dsiPanPart } from "../../../client/src/hardware/models/dsiUnderside";
import { DSI_DIMENSIONS } from "../../../client/src/hardware/models/dimensions";

it.each([false, true])("fits the 92 mm DSi pen in its right-side holder and clears the opening (preview %s)", preview => {
  const { pullTab, shaft } = dsiPanPart.create(preview);
  pullTab.computeBoundingBox();
  shaft.computeBoundingBox();
  const tip = shaft.boundingBox!.min.x;
  const cap = pullTab.boundingBox!.max.x;
  const opening = DSI_DIMENSIONS.width / 2;
  expect(cap - tip).toBeCloseTo(9.2, 5);
  expect(cap - opening).toBeCloseTo(0.04, 5);
  expect(tip + DSI_STYLUS_TRAVEL - opening).toBeCloseTo(0.12, 5);
});
