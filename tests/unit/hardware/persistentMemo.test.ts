import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { decode, encode } from "../../../client/src/hardware/models/persistentMemo";
import { packGeometryAsset, unpackGeometryAsset } from "../../../client/src/hardware/models/geometryAsset";

const raw = (a: THREE.TypedArray) => Buffer.from(a.buffer, a.byteOffset, a.byteLength);

describe("stored console shapes", () => {
  it.each([
    ["IndexedDB", (value: unknown) => structuredClone(value)],
    ["a baked asset", (value: unknown) => unpackGeometryAsset(packGeometryAsset({ test: value }).buffer).test],
  ] as const)("round-trips geometry byte for byte through %s", (_name, roundTrip) => {
    const lathe = new THREE.LatheGeometry([new THREE.Vector2(0, -1), new THREE.Vector2(1, 0), new THREE.Vector2(0, 1)], 24);
    lathe.addGroup(0, 36, 1);
    lathe.addGroup(36, Infinity, 0);
    lathe.computeBoundingBox();
    lathe.userData = { seam: 2 };
    const shape = { knuckleX: 3.25, pieces: [{ finish: "shell", rigid: true, geometry: lathe }], none: null };
    const back = decode(roundTrip(encode(shape))) as typeof shape;
    expect(back.knuckleX).toBe(3.25);
    expect(back.none).toBeNull();
    expect(back.pieces[0].finish).toBe("shell");
    const g = back.pieces[0].geometry;
    expect(Object.keys(g.attributes)).toEqual(Object.keys(lathe.attributes));
    for (const name of Object.keys(lathe.attributes)) {
      const a = lathe.attributes[name] as THREE.BufferAttribute;
      const b = g.attributes[name] as THREE.BufferAttribute;
      expect([b.itemSize, b.normalized, b.array.constructor]).toEqual([a.itemSize, a.normalized, a.array.constructor]);
      expect(raw(b.array).equals(raw(a.array))).toBe(true);
    }
    expect(raw(g.index!.array).equals(raw(lathe.index!.array))).toBe(true);
    expect(g.groups).toEqual(lathe.groups);
    expect(g.drawRange).toEqual(lathe.drawRange);
    expect(g.boundingBox).toEqual(lathe.boundingBox);
    expect(g.userData).toEqual({ seam: 2 });
  });

  it("skips values it cannot store, so they are rebuilt instead", () => {
    expect(encode({ map: new THREE.Texture() })).toBeUndefined();
    expect(encode([() => 1])).toBeUndefined();
  });
});
