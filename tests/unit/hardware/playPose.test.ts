import { PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { DS_DIMENSIONS, DSI_DIMENSIONS, DSI_XL_DIMENSIONS, modelPoints } from "../../../client/src/hardware/models/dimensions";
import { computePlayPose, FOV, playScreenPoints, type PlayInsets } from "../../../client/src/hardware/playPose";

function project(points: Vector3[], width: number, height: number, pose: ReturnType<typeof computePlayPose>) {
  const camera = new PerspectiveCamera(FOV, width / height);
  camera.position.copy(pose.position);
  camera.lookAt(pose.target);
  camera.updateMatrixWorld();
  return points.map((point) => {
    const { x, y, z } = point.clone().project(camera);
    return { x: (x + 1) * width / 2, y: (1 - y) * height / 2, depth: z };
  });
}

function expectWithin(points: ReturnType<typeof project>, width: number, height: number, insets: PlayInsets) {
  for (const point of points) {
    expect(point.x).toBeGreaterThanOrEqual(insets.side - 0.001);
    expect(point.x).toBeLessThanOrEqual(width - insets.side + 0.001);
    expect(point.y).toBeGreaterThanOrEqual(insets.top - 0.001);
    expect(point.y).toBeLessThanOrEqual(height - insets.bottom + 0.001);
    expect(Math.abs(point.depth)).toBeLessThan(1);
  }
}

describe("play camera framing", () => {
  const models = [
    { name: "Lite", dims: undefined },
    { name: "original DS", dims: DS_DIMENSIONS },
    { name: "DSi", dims: DSI_DIMENSIONS },
    { name: "DSi XL", dims: DSI_XL_DIMENSIONS },
  ];

  it.each(models)("fills a phone with both upright LCDs on $name", ({ dims }) => {
    const width = 390;
    const height = 844;
    const insets = { top: 108, bottom: 78, side: 14 };
    for (const flat of [false, true]) {
      const pose = computePlayPose(width, height, insets, dims, flat);
      const { top, bottom, topCenter, bottomCenter } = playScreenPoints(dims, flat);
      const [topMiddle, bottomMiddle] = project([topCenter, bottomCenter], width, height, pose);
      expect(topMiddle.y).toBeLessThan(bottomMiddle.y);
      expect(topMiddle.x).toBeCloseTo(width / 2);
      expect(bottomMiddle.x).toBeCloseTo(width / 2);
      const topCorners = project(top, width, height, pose);
      const bottomCorners = project(bottom, width, height, pose);
      for (const corners of [topCorners, bottomCorners]) {
        expectWithin(corners, width, height, insets);
        expect(corners[2].x - corners[0].x).toBeGreaterThan(width * 0.78);
        expect(corners[3].x - corners[1].x).toBeGreaterThan(width * 0.78);
      }
      // The top LCD's edge closer to +Z in lid space is physically higher on screen.
      expect(topCorners[1].y).toBeLessThan(topCorners[0].y);
      expect(bottomCorners[1].y).toBeGreaterThan(bottomCorners[0].y);
    }
  });

  it("keeps the landscape shell and the closed phone shell in frame", () => {
    const insets = { top: 60, bottom: 30, side: 14 };
    for (const [width, height, open] of [[1280, 800, true], [390, 844, false]] as const) {
      for (const { dims } of models) {
        const pose = computePlayPose(width, height, insets, dims, false, open);
        expectWithin(project(modelPoints(dims), width, height, pose), width, height, insets);
      }
    }
  });
});
