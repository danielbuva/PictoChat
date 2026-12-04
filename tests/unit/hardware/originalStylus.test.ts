import * as THREE from "three";
import { expect, it } from "vitest";
import { DS_DIMENSIONS } from "../../../client/src/hardware/models/dimensions";
import { DS_STYLUS_HOLDER, DS_STYLUS_TRAVEL, originalInsertsPart, trayGeometry } from "../../../client/src/hardware/models/originalDSUnderside";

it.each([false, true])("fits the published 75 × 4 mm original DS stylus (preview %s)", preview => {
  const { grip, shaft } = originalInsertsPart.create(preview);
  grip.computeBoundingBox();
  shaft.computeBoundingBox();
  const cap = grip.boundingBox!;
  const tip = shaft.boundingBox!.min.x;
  expect(cap.max.x - tip).toBeCloseTo(7.5, 5);
  expect(cap.max.y - cap.min.y).toBeCloseTo(0.4, 5);
  expect(tip + DS_STYLUS_TRAVEL).toBeCloseTo(0.1, 5);
});

it("keeps a clear axial passage inside the original rear shell", () => {
  const tray = new THREE.Mesh(trayGeometry(DS_DIMENSIONS.baseThickness * 0.74), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const [x, y, z] = DS_STYLUS_HOLDER;
  const inward = new THREE.Vector3(0, 0, -1);
  const { grip, shaft } = originalInsertsPart.create(false);
  for (const part of [grip, shaft]) {
    const profile = part.attributes.position;
    for (let i = 0; i < profile.count; i++) {
      // The holder turns local +X onto the tray's +Z. The writing tip points inward.
      const origin = new THREE.Vector3(x - profile.getZ(i), y + profile.getY(i), z);
      const hit = new THREE.Raycaster(origin, inward).intersectObject(tray)[0];
      expect(hit?.distance).toBeGreaterThan(-profile.getX(i));
    }
  }
});
