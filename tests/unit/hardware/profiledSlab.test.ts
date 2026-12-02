import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { conformToFace, faceDecal, profiledSlab } from "../../../client/src/hardware/geometry";
import {
  dsInnerBottomHeight, dsInnerTopHeight, dsOuterBottomHeight, dsOuterTopHeight,
  dsiInnerBottomHeight, dsiInnerTopHeight, dsiOuterBottomHeight, dsiOuterTopHeight,
  dsiXLInnerBottomHeight, dsiXLInnerTopHeight, dsiXLOuterBottomHeight, dsiXLOuterTopHeight,
  liteInnerBottomHeight, liteInnerTopHeight, liteOuterBottomHeight, liteOuterTopHeight, screenSeat,
} from "../../../client/src/hardware/models/surfaces";

/** Average normal of vertices near a point. */
function normalNear(g: THREE.BufferGeometry, p: THREE.Vector3, r = 0.3) {
  const pos = g.attributes.position;
  const nor = g.attributes.normal;
  const sum = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    if (new THREE.Vector3().fromBufferAttribute(pos, i).distanceTo(p) < r) sum.add(new THREE.Vector3().fromBufferAttribute(nor, i));
  }
  return sum.normalize();
}

function heightAt(geometry: THREE.BufferGeometry, x: number, z: number, fromTop = true) {
  const side = fromTop ? 1 : -1;
  const mesh = new THREE.Mesh(geometry);
  const ray = new THREE.Raycaster(new THREE.Vector3(x, side * 2, z), new THREE.Vector3(0, -side, 0));
  return ray.intersectObject(mesh)[0]?.point.y;
}

describe("profiledSlab", () => {
  const base = { w: 10, d: 6, t: 1, rRear: 0.4, rFront: 0.6, bevelBottom: 0.3, bevelTop: 0.02 };

  it("faces outward on every side and keeps its size", () => {
    const g = profiledSlab(base);
    g.computeBoundingBox();
    const b = g.boundingBox!;
    expect(b.max.x - b.min.x).toBeCloseTo(10, 2);
    expect(b.max.z - b.min.z).toBeCloseTo(6, 2);
    expect(b.max.y - b.min.y).toBeCloseTo(1, 2);
    expect(normalNear(g, new THREE.Vector3(0, 0.5, 0)).y).toBeGreaterThan(0.9);
    expect(normalNear(g, new THREE.Vector3(0, -0.5, 0)).y).toBeLessThan(-0.9);
    expect(normalNear(g, new THREE.Vector3(5, 0, -2.6)).x).toBeGreaterThan(0.9);
    expect(normalNear(g, new THREE.Vector3(4.4, 0, 3)).z).toBeGreaterThan(0.9);
  });

  it("domes and dishes its faces without moving the rim", () => {
    const dome = profiledSlab({ ...base, top: (u, v) => 0.2 * (1 - u * u) * (1 - v * v) });
    dome.computeBoundingBox();
    expect(dome.boundingBox!.max.y).toBeCloseTo(0.7, 2);
    const dish = profiledSlab({ ...base, top: (u, v) => -0.1 * (1 - u * u) * (1 - v * v) });
    dish.computeBoundingBox();
    expect(dish.boundingBox!.max.y).toBeCloseTo(0.5, 2);
  });

  it("samples curves across the straight spans and offsets the underside outward", () => {
    const surface = (u: number, v: number) => 0.08 * (1 - u * u) * (1 - v * v);
    const g = profiledSlab({ ...base, bevelTop: 0, bevelBottom: 0, top: surface, bottom: surface });
    expect(heightAt(g, 0.7, 1.8)).toBeCloseTo(0.5 + surface(0.7 / 5, 1.8 / 3), 3);
    expect(heightAt(g, -1.7, 2.1, false)).toBeCloseTo(-0.5 - surface(-1.7 / 5, 2.1 / 3), 3);
  });

  it("bends both sides of a mounted slab without changing its thickness", () => {
    const offset = (x: number, z: number) => 0.01 * x - 0.02 * z;
    const g = profiledSlab({ ...base, offset });
    expect(heightAt(g, 2, 1.5)).toBeCloseTo(0.5 + offset(2, 1.5), 4);
    expect(heightAt(g, 2, 1.5, false)).toBeCloseTo(-0.5 + offset(2, 1.5), 4);
  });
});

describe("shell face mounts", () => {
  it("uses the detail's absolute x and z when adding the shell height to its relief", () => {
    const geometry = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2).translate(0, 0.02, 0);
    const height = (x: number, z: number) => 0.01 * x - 0.02 * z;
    conformToFace(geometry, height, 4, 3);
    expect(heightAt(geometry, 0.5, -0.5)).toBeCloseTo(0.02 + height(4.5, 2.5), 5);
    expect(heightAt(faceDecal(2, 2, height, 4, 3), 0.5, -0.5)).toBeCloseTo(height(4.5, 2.5), 5);
  });

  it("keeps the rigid screen above the shell with support extending below the dish", () => {
    const height = (x: number, z: number) => -0.07 + 0.006 * ((x - 1) ** 2 + (z - 2) ** 2);
    const { geometry, supportY, screenY } = screenSeat(height, 4, 4, 0.2, 1, 2);
    expect(screenY).toBeGreaterThan(height(3, 4));
    expect(heightAt(geometry, 0, 0)! + supportY).toBeCloseTo(screenY, 2);
    expect(heightAt(geometry, 0, 0, false)! + supportY).toBeLessThan(height(1, 2));
  });

  it("exposes the intended outward height at the centre of each shell face", () => {
    expect(dsInnerBottomHeight(0, 3.6)).toBeGreaterThan(0.03);
    expect(dsOuterTopHeight(0, 3.9)).toBeLessThan(-0.03);
    for (const height of [liteInnerTopHeight, liteInnerBottomHeight, dsiInnerTopHeight, dsiInnerBottomHeight, dsiXLInnerTopHeight, dsiXLInnerBottomHeight]) {
      expect(height(0, 3.7)).toBeLessThan(-0.03);
      expect(height(0, 3.7)).toBeGreaterThanOrEqual(-0.08);
    }
    for (const height of [dsInnerTopHeight, dsOuterBottomHeight, liteOuterTopHeight, liteOuterBottomHeight, dsiOuterTopHeight, dsiOuterBottomHeight, dsiXLOuterTopHeight, dsiXLOuterBottomHeight]) {
      expect(height(0, 3.7)).toBe(0);
    }
  });
});
