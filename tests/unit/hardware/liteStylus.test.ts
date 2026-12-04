import * as THREE from "three";
import { expect, it } from "vitest";
import { simplifyPreview } from "../../../client/build/previewGeometry";
import { BASE_TOP, DEPTH, R, TB } from "../../../client/src/hardware/dims";
import { liteShellPart } from "../../../client/src/hardware/models/DSLite";
import { LITE_BASE_WIDTH } from "../../../client/src/hardware/models/liteDeck";
import { litePanPart, LITE_PAN_HEIGHT, LITE_STYLUS_TRAVEL, LITE_STYLUS_Y, LITE_STYLUS_Z } from "../../../client/src/hardware/models/liteUnderside";
import { decode, encode } from "../../../client/src/hardware/models/persistentMemo";
import { compactPreviewParts, expandPreviewPart } from "../../../client/src/hardware/models/previewGeometry";

// Conservatively project every triangle whose axial bounds enter the pen's full
// seated length. The resulting circle must also admit the widest part of the grip.
function boreRadius(geometry: THREE.BufferGeometry, tipX: number) {
  const vertices = geometry.getAttribute("position");
  const indices = geometry.getIndex()!;
  const points = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const axis = new THREE.Vector3(0, LITE_STYLUS_Y, LITE_STYLUS_Z);
  const nearest = new THREE.Vector3();
  const edge = new THREE.Line3();
  let squared = Infinity;
  for (let i = 0; i < indices.count; i += 3) {
    points.forEach((p, j) => p.fromBufferAttribute(vertices, indices.getX(i + j)));
    if (points.every(p => p.x < tipX) || points.every(p => p.x > LITE_BASE_WIDTH / 2)) continue;
    points.forEach(p => { p.x = 0; });
    if (THREE.Triangle.containsPoint(axis, points[0], points[1], points[2])) return 0;
    points.forEach((p, j) => {
      const q = points[(j + 1) % 3];
      const closest = p.equals(q) ? p : edge.set(p, q).closestPointToPoint(axis, true, nearest);
      squared = Math.min(squared, closest.distanceToSquared(axis));
    });
  }
  return Math.sqrt(squared);
}

it.each([false, true])("clears the right-hand sleeve along the whole USG-004 stroke (preview %s)", async preview => {
  const { base, stylus, stylusGrip } = liteShellPart.create(preview);
  const { pieces } = litePanPart.create(preview);
  let geometry = { base, stylus, stylusGrip, pieces };
  if (preview) {
    const packed = encode(geometry) as Record<string, unknown>;
    await simplifyPreview(packed);
    compactPreviewParts(packed);
    expandPreviewPart(packed);
    geometry = decode(packed) as typeof geometry;
  }
  geometry.stylus.computeBoundingBox();
  geometry.stylusGrip.computeBoundingBox();
  const tip = geometry.stylus.boundingBox!.min.x;
  const cap = geometry.stylusGrip.boundingBox!.max.x;
  expect(cap).toBeCloseTo(0, 3);
  expect(cap - tip).toBeCloseTo(8.75, 3);
  expect(tip + LITE_STYLUS_TRAVEL).toBeCloseTo(0.10, 3);
  let radius = 0;
  for (const part of [geometry.stylus, geometry.stylusGrip]) {
    const profile = part.getAttribute("position");
    for (let i = 0; i < profile.count; i++) radius = Math.max(radius, Math.hypot(profile.getY(i), profile.getZ(i)));
  }
  expect(radius * 2).toBeCloseTo(0.49, 2);
  geometry.base.translate(0, BASE_TOP - (TB - LITE_PAN_HEIGHT) / 2, DEPTH / 2 - R);
  for (const shell of [{ finish: "upper deck", geometry: geometry.base }, ...geometry.pieces]) {
    expect(boreRadius(shell.geometry, LITE_BASE_WIDTH / 2 + tip), shell.finish).toBeGreaterThan(radius);
  }
});
