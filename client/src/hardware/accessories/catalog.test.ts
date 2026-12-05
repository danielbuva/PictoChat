import { describe, expect, it } from "vitest";
import { Vector3 } from "three";
import { migrateStore, useStore } from "../../store/profile";
import { CHARMS, type CharmId } from "./catalog";
import { CHARM_RADIUS, createCharm } from "./charms";
import { LoopGeometry } from "./LoopGeometry";

describe("accessories", () => {
  it("migrates a saved single charm and wrist strap", () => {
    const previous = { hardware: { charm: "star", strap: "blue", shell: "ice-blue" }, view: "3d" };
    expect(migrateStore(previous, 3)).toMatchObject({
      ...previous,
      hardware: { ...previous.hardware, charms: ["star"], stickers: [] },
    });
  });

  it("enforces the limit and retains selections during a model swap", () => {
    const { hardware: original, setHardware } = useStore.getState();
    try {
      setHardware({ charms: ["cat", "star", "star", "heart", "strawberry"], stickers: ["peach", "peach", "spark"], strap: "pink" });
      setHardware({ model: "dsi" });
      expect(useStore.getState().hardware).toMatchObject({
        charms: ["cat", "star", "heart"], stickers: ["peach", "spark"], strap: "pink", charm: "cat",
      });
      setHardware({ charm: null });
      expect(useStore.getState().hardware.charms).toEqual([]);
    } finally {
      useStore.setState({ hardware: original });
    }
  });

  it("writes and rehydrates accessory selections through the profile store", async () => {
    const original = useStore.getState().hardware;
    const storage = useStore.persist.getOptions().storage;
    const saved = new Map();
    useStore.persist.setOptions({
      storage: {
        getItem: (key) => saved.get(key) ?? null,
        setItem: (key, value) => { saved.set(key, value); },
        removeItem: (key) => { saved.delete(key); },
      },
    });
    try {
      useStore.getState().setHardware({ charms: ["cartridge", "strawberry"], strap: "blue", stickers: ["orbit", "cloud"] });
      const snapshot = saved.get("dualscreen:v1");
      expect(snapshot.version).toBe(5);
      useStore.setState({ hardware: original });
      saved.set("dualscreen:v1", snapshot);
      await useStore.persist.rehydrate();
      expect(useStore.getState().hardware).toMatchObject({
        charms: ["cartridge", "strawberry"], strap: "blue", stickers: ["orbit", "cloud"], charm: "cartridge",
      });
    } finally {
      useStore.persist.setOptions({ storage });
      useStore.setState({ hardware: original });
    }
  });

  it("merges each procedural charm into one finite mesh inside its collision sphere", () => {
    const vertex = new Vector3();
    for (const id of Object.keys(CHARMS) as CharmId[]) {
      const geometry = createCharm(id);
      const position = geometry.getAttribute("position");
      expect(geometry.groups).toHaveLength(0);
      expect(geometry.getAttribute("color").count).toEqual(position.count);
      let largest = 0;
      for (let i = 0; i < position.count; i++) largest = Math.max(largest, vertex.fromBufferAttribute(position, i).length());
      expect(largest).toBeLessThanOrEqual(CHARM_RADIUS);
      geometry.dispose();
    }
  });

  it("drapes both wrist loops above the table with finite vertices", () => {
    const spine = Array.from({ length: 12 }, (_, i) => new Vector3(i * 0.08, 0.07, -i * 0.59));
    for (const style of ["blue", "pink"] as const) {
      const geometry = new LoopGeometry(style, 11);
      geometry.update(spine, new Vector3(0, 0, -1), 0, []);
      const position = geometry.getAttribute("position");
      const normal = geometry.getAttribute("normal");
      const vertex = new Vector3();
      let minimum = Infinity;
      for (let i = 0; i < position.count; i++) {
        minimum = Math.min(minimum, position.getY(i));
        expect(vertex.fromBufferAttribute(normal, i).length()).toBeCloseTo(1);
      }
      expect(minimum).toBeGreaterThanOrEqual(-1e-6);
      expect(geometry.index?.count).toBe(position.count * 6);
      const index = geometry.index;
      const oldX = position.getX(0);
      const shift = new Vector3(0.5, 0, 0);
      geometry.update(spine.map((point) => point.clone().add(shift)), new Vector3(0, 0, -1), 0, []);
      expect(geometry.getAttribute("position")).toBe(position);
      expect(geometry.getAttribute("normal")).toBe(normal);
      expect(geometry.index).toBe(index);
      expect(position.getX(0)).toBeCloseTo(oldX + 0.5);
      geometry.dispose();
    }
  });
});
