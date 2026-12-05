import { PerspectiveCamera, Vector3 } from "three";
import posters from "../../../client/src/hardware/consolePosters.json";
import { describe, expect, it } from "vitest";
import { BASE_BOTTOM, FRONT, R, W } from "../../../client/src/hardware/dims";
import { DS_DIMENSIONS, DSI_DIMENSIONS, DSI_XL_DIMENSIONS, modelPoints, tableOffset } from "../../../client/src/hardware/models/dimensions";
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

  it("keeps the landscape shell in frame", () => {
    const insets = { top: 60, bottom: 30, side: 14 };
    for (const { dims } of models) {
      const pose = computePlayPose(1280, 800, insets, dims);
      expectWithin(project(modelPoints(dims), 1280, 800, pose), 1280, 800, insets);
    }
  });

  it.each(models)("frames the open $name sideways on portrait and landscape displays", ({ dims }) => {
    const insets = { top: 108, bottom: 78, side: 14 };
    for (const [width, height] of [[390, 844], [844, 390], [1280, 800]]) {
      for (const right of [true, false]) {
        const pose = computePlayPose(width, height, insets, dims, false, true, right ? "book-right" : "book-left");
        const { top, bottom, topCenter, bottomCenter } = playScreenPoints(dims, true);
        const turn = (points: Vector3[]) => points.map((point) =>
          point.clone().applyAxisAngle(new Vector3(0, 1, 0), right ? Math.PI / 2 : -Math.PI / 2),
        );
        const lcds = project(turn([...top, ...bottom]), width, height, pose);
        expectWithin(lcds, width, height, insets);
        expectWithin(project(turn(modelPoints(dims, true)), width, height, pose), width, height, insets);
        const [topMiddle, bottomMiddle] = project(turn([topCenter, bottomCenter]), width, height, pose);
        expect(right ? bottomMiddle.x - topMiddle.x : topMiddle.x - bottomMiddle.x).toBeGreaterThan(0);
        expect(Math.abs(topMiddle.y - bottomMiddle.y)).toBeLessThan(height * 0.015);
        // Source left-to-right reads bottom-to-top in book-right and top-to-bottom in book-left.
        expect(right ? lcds[4].y - lcds[6].y : lcds[6].y - lcds[4].y).toBeGreaterThan(0);
      }
    }
  });

  it.each(models)("centers the actual closed $name shell in the phone viewport", ({ dims }) => {
    const width = 390, height = 844;
    const insets = { top: 108, bottom: 78, side: 14 };
    const halfWidth = (dims?.width ?? W) / 2;
    const radius = dims?.hingeRadius ?? R;
    const front = dims ? dims.depth - radius : FRONT;
    const top = dims ? tableOffset(dims) + dims.lidThickness / 2 : R;
    const baseTop = top - (dims?.lidThickness ?? 2 * R);
    const points = [-halfWidth, halfWidth].flatMap((x) => [
      ...[BASE_BOTTOM, baseTop].flatMap((y) => [-radius, front].map((z) => new Vector3(x, y, z))),
      ...[baseTop, top].flatMap((y) => [0, front].map((z) => new Vector3(x, y, z))),
    ]);
    const pose = computePlayPose(width, height, insets, dims, false, false);
    const projected = project(points, width, height, pose);
    expectWithin(projected, width, height, insets);
    const ys = projected.map(({ y }) => y);
    expect(Math.abs((Math.min(...ys) + Math.max(...ys)) / 2 - (height + insets.top - insets.bottom) / 2)).toBeLessThan(5);
  });
});

it("keeps the camera and both LCDs fixed for every responsive stock poster crop", () => {
  const dims = { lite: undefined, phat: DS_DIMENSIONS, dsi: DSI_DIMENSIONS, dsixl: DSI_XL_DIMENSIONS };
  for (const { width, minWidth: limits, height, insets } of posters) for (const [model, minWidth] of Object.entries(limits)) {
    const pose = (w: number) => computePlayPose(w, height, insets, dims[model as keyof typeof dims]);
    const full = pose(width);
    for (const w of [minWidth, Math.round((width + minWidth) / 2), width - 2]) {
      if (w < minWidth) continue;
      const crop = pose(w);
      expect(crop.position.distanceTo(full.position)).toBeLessThan(1e-8);
      expect(crop.target.distanceTo(full.target)).toBeLessThan(1e-8);
    }
  }
});
