import { describe, expect, it } from "vitest";
import { BoxGeometry, Group, InstancedMesh, Mesh, MeshStandardMaterial, Texture } from "three";
import { bodyMemory, retentionBudget } from "../../../client/src/hardware/modelRetention";

describe("mounted console retention", () => {
  it("requires a positive device hint and leaves room for the running app", () => {
    expect(retentionBudget()).toBe(0);
    expect(retentionBudget(2)).toBe(0);
    expect(retentionBudget(4)).toBe(64 * 1024 ** 2);
    expect(retentionBudget(8)).toBe(128 * 1024 ** 2);
    expect(retentionBudget(8, { jsHeapSizeLimit: 1000, usedJSHeapSize: 900 })).toBe(25);
    expect(retentionBudget(8, { jsHeapSizeLimit: 1000, usedJSHeapSize: 1024 })).toBe(0);
  });

  it("counts shared attributes once, instance buffers, and only the body's own textures", () => {
    const root = new Group();
    const geometry = new BoxGeometry();
    const lcd = new Texture({ width: 256, height: 192 });
    const print = new Texture({ width: 128, height: 128 });
    const material = new MeshStandardMaterial({ map: lcd, bumpMap: print });
    root.add(new Mesh(geometry, material), new InstancedMesh(geometry, material, 2));
    const buffers = [geometry.index!, ...Object.values(geometry.attributes)];
    const geometryBytes = buffers.reduce((sum, attribute) => sum + attribute.array.byteLength, 0) + 2 * 16 * 4;
    const textureBytes = Math.ceil(128 * 128 * 4 * 4 / 3);
    expect(bodyMemory(root, [lcd])).toEqual({ geometryBytes, textureBytes, estimatedBytes: 2 * (geometryBytes + textureBytes) });
  });
});
