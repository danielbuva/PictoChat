import * as THREE from "three";
import { mergeVertices as threeMergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { describe, expect, it } from "vitest";
import { mergeVertices } from "../../../client/src/hardware/geometry";

const bytes = (a: ArrayLike<number> & { buffer?: ArrayBufferLike }) => Array.from(a as ArrayLike<number>);

function expectIdentical(a: THREE.BufferGeometry, b: THREE.BufferGeometry) {
  expect(Object.keys(a.attributes)).toEqual(Object.keys(b.attributes));
  for (const name of Object.keys(a.attributes)) {
    const x = a.attributes[name] as THREE.BufferAttribute;
    const y = b.attributes[name] as THREE.BufferAttribute;
    expect(x.array.constructor).toBe(y.array.constructor);
    expect([x.itemSize, x.normalized, x.count]).toEqual([y.itemSize, y.normalized, y.count]);
    expect(Buffer.from(x.array.buffer, x.array.byteOffset, x.array.byteLength).equals(
      Buffer.from(y.array.buffer, y.array.byteOffset, y.array.byteLength))).toBe(true);
  }
  expect(a.index!.array.constructor).toBe(b.index!.array.constructor);
  expect(bytes(a.index!.array)).toEqual(bytes(b.index!.array));
  expect(a.groups).toEqual(b.groups);
  expect(a.drawRange).toEqual(b.drawRange);
}

/** Deterministic noise so near-coincident vertices straddle the tolerance grid. */
function jitter(geometry: THREE.BufferGeometry, amount: number, seed = 7) {
  const p = geometry.attributes.position;
  for (let i = 0; i < p.array.length; i++) {
    seed = (seed * 16807) % 2147483647;
    (p.array as Float32Array)[i] += ((seed / 2147483647) - 0.5) * amount;
  }
  return geometry;
}

describe("mergeVertices", () => {
  const cases: [string, () => THREE.BufferGeometry][] = [
    ["extrusion with groups", () => {
      const shape = new THREE.Shape().absarc(0, 0, 1.3, 0, Math.PI * 2, false);
      shape.holes.push(new THREE.Path().absarc(0.2, 0, 0.4, 0, Math.PI * 2, true));
      const g = new THREE.ExtrudeGeometry(shape, { depth: 0.4, bevelEnabled: true, bevelSegments: 5, curveSegments: 40 });
      g.deleteAttribute("normal");
      return g;
    }],
    ["indexed sphere with normals and uvs", () => new THREE.SphereGeometry(2, 48, 32)],
    ["non-indexed with vertex colours", () => {
      const g = new THREE.TorusKnotGeometry(1, 0.3, 120, 16).toNonIndexed();
      const colors = new Float32Array(g.attributes.position.count * 3).map((_, i) => (i % 7) / 7);
      g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
      return g;
    }],
    ["jittered near the tolerance", () => jitter(new THREE.PlaneGeometry(4, 4, 60, 60).toNonIndexed(), 2e-4)],
    ["more than 65535 vertices", () => new THREE.SphereGeometry(1, 300, 240).toNonIndexed()],
  ];
  for (const [name, make] of cases) {
    for (const tolerance of [1e-4, 1e-3, 0.05]) {
      it(`matches three byte for byte: ${name}, tolerance ${tolerance}`, () => {
        expectIdentical(mergeVertices(make(), tolerance), threeMergeVertices(make(), tolerance));
      });
    }
  }
});
