import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { consoleYaw, mapFlatTouch, type Orientation } from "../../client/src/orientation";

const displayCorners = [[0, 0], [1, 0], [1, 1], [0, 1]] as const;

describe("console orientation", () => {
  it.each([
    ["normal", 0, 0],
    ["book-right", Math.PI / 2, 1],
    ["book-left", -Math.PI / 2, -1],
  ] as const)("rotates %s so the base ends up on the correct side", (orientation, angle, right) => {
    expect(consoleYaw(orientation)).toBe(angle);
    const base = new Vector3(0, 0, 1).applyAxisAngle(new Vector3(0, 1, 0), angle);
    expect(base.x).toBeCloseTo(right);
  });

  const mappings = [
    { orientation: "normal", logicalCorners: [[0, 0], [256, 0], [256, 192], [0, 192]] },
    { orientation: "book-right", logicalCorners: [[256, 0], [256, 192], [0, 192], [0, 0]] },
    { orientation: "book-left", logicalCorners: [[0, 192], [0, 0], [256, 0], [256, 192]] },
  ] satisfies { orientation: Orientation; logicalCorners: number[][] }[];

  it.each(mappings)("maps all four $orientation corners back to LCD pixels", ({ orientation, logicalCorners }) => {
    const points = displayCorners.map(([u, v]) => {
      const { x, y } = mapFlatTouch(u, v, orientation);
      return [x, y];
    });
    expect(points).toEqual(logicalCorners);
  });

  it("keeps fractional and out-of-bounds positions during a captured stroke", () => {
    expect(mapFlatTouch(-0.25, 0.625, "book-right")).toEqual({ x: 96, y: -48 });
    expect(mapFlatTouch(0.125, 0.25, "book-left")).toEqual({ x: 64, y: 168 });
    expect(mapFlatTouch(0.5, 0.3, "book-left")).toEqual({ x: 76.8, y: 96 });
  });
});
