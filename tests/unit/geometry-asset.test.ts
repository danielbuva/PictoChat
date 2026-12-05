import { describe, expect, it } from "vitest";
import { compactFloatAttribute } from "../../client/build/finalGeometry";
import { packGeometryAsset, unpackGeometryAsset } from "../../client/src/hardware/models/geometryAsset";

describe("final mesh float dictionaries", () => {
  it("round-trips mixed axes, typed indices and every IEEE-754 bit", () => {
    const special = [0, 0x80000000, 0x7fc12345, 0xffa98765, 0x7f800000, 0xff800000];
    const words = new Uint32Array(8192 * 3);
    let state = 17;
    for (let i = 0; i < words.length; i += 3) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      words[i] = special[state % special.length];
      words[i + 1] = state;
      words[i + 2] = state % 700;
    }
    const array = new Float32Array(words.buffer);
    expect(compactFloatAttribute(array, 3)?.$float32Axes).toHaveLength(3);
    const parts = { attributes: [["position", array, 3, false]], index: new Uint16Array([2, 0, 1]) };
    const asset = packGeometryAsset(parts, compactFloatAttribute);
    const restored = unpackGeometryAsset(asset.buffer) as typeof parts;
    expect(packGeometryAsset(restored)).toEqual(packGeometryAsset(parts));
  });

  it("rejects a table entry outside its dictionary", () => {
    const packed = packGeometryAsset({ attribute: { $float32Axes: [{ words: new Uint32Array([0]), indices: new Uint8Array([1]) }] } });
    expect(() => unpackGeometryAsset(packed.buffer)).toThrow("Invalid float attribute index");
  });
});
