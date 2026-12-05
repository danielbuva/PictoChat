import { describe, expect, it } from "vitest";
import { useStore } from "../../client/src/store/profile";
import { defaultTransform, drawSticker } from "../../client/src/hardware/accessories/stickerArt";
import type { StickerTransform } from "../../client/src/hardware/accessories/placement";

function transforms(placement?: StickerTransform) {
  const values: number[][] = [];
  const g = new Proxy({}, { get: (_, method) => (...args: number[]) => {
    if (method === "translate" || method === "rotate" || method === "scale") values.push(args);
  } }) as CanvasRenderingContext2D;
  drawSticker(g, "peach", 10, 5, placement);
  return values;
}

describe("outer lid coordinates", () => {
  it("retains the legacy peach texture coordinates and original artwork size", () => {
    expect(transforms()).toEqual([[0.20 * 10, 0.36 * 5], [-0.2], [.0194, .0194]]);
    expect(defaultTransform("peach")).toEqual({ x: .8, y: .64, rotation: 0, scale: 1 });
  });
  it("remembers a per-model custom colour and drops transforms for removed stickers", () => {
    const { hardware, setHardware } = useStore.getState();
    try {
      const placement = { peach: { x: 0.8, y: 0.6, scale: 2, rotation: 35 } };
      setHardware({ model: "lite", shell: "#123456", stickers: ["peach"], stickerPlacement: placement });
      setHardware({ model: "dsi", shell: "matte-white" });
      setHardware({ model: "lite" });
      expect(useStore.getState().hardware).toMatchObject({ shell: "#123456", stickerPlacement: placement });
      setHardware({ stickers: [] });
      expect(useStore.getState().hardware.stickerPlacement).toEqual({});
    } finally { useStore.setState({ hardware }); }
  });

  it("places new stickers in the editor's hinge-at-top frame", () => {
    const [position, angle, size] = transforms({ x: .3, y: .8, rotation: 90, scale: 2 });
    expect(position[0]).toBe(7);
    expect(position[1]).toBeCloseTo(1);
    expect(angle).toEqual([-0.2 + Math.PI / 2]);
    expect(size).toEqual([.0388, .0388]);
  });
});
