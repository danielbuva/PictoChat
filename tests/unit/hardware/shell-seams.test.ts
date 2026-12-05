import { expect, it } from "vitest";
import { DEPTH, TB } from "../../../client/src/hardware/dims";
import { liteShellPart } from "../../../client/src/hardware/models/DSLite";
import { LITE_PAN_HEIGHT } from "../../../client/src/hardware/models/liteUnderside";
import { DSI_DIMENSIONS } from "../../../client/src/hardware/models/dimensions";
import { DSI_BASE_FRONT_RADIUS, dsiPanPart } from "../../../client/src/hardware/models/dsiUnderside";

it.each([false, true])("keeps the Lite rear skirt above the shoulder joint (preview %s)", preview => {
  const thickness = TB - LITE_PAN_HEIGHT;
  const { base } = liteShellPart.create(preview);
  const vertices = base.getAttribute("position");
  const rear = Array.from({ length: vertices.count }, (_, i) => i).filter(i =>
    Math.abs(vertices.getX(i)) > 5.15 && vertices.getZ(i) < -DEPTH / 2 + 0.36);
  expect(rear.length).toBeGreaterThan(10);
  const lowest = Math.min(...rear.map(i => vertices.getY(i)));
  expect(lowest).toBeGreaterThanOrEqual(-thickness / 2 - 1e-6);
});

it.each([false, true])("rotates the Camera grain coordinates around the front edge (preview %s)", preview => {
  const { width, depth, hingeRadius } = DSI_DIMENSIONS;
  const { pan } = dsiPanPart.create(preview);
  const vertices = pan.getAttribute("position");
  const uv = pan.getAttribute("uv");
  const edge = Array.from({ length: vertices.count }, (_, i) => i).filter(i =>
    Math.abs(vertices.getX(i) - (width / 2 - DSI_BASE_FRONT_RADIUS)) < 1e-5 &&
    Math.abs(vertices.getZ(i) - (depth - hingeRadius)) < 1e-5);
  expect(edge.length).toBeGreaterThanOrEqual(2);
  const textureHeight = edge.map(i => uv.getY(i));
  expect(Math.max(...textureHeight) - Math.min(...textureHeight)).toBeGreaterThan(0.01);
});
