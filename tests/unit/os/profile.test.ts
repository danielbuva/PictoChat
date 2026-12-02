import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, migrateStore, useStore } from "../../../client/src/store/profile";

describe("persisted store migration", () => {
  it("defaults new and existing stores to Normal and restores any saved orientation", () => {
    const initial = useStore.getInitialState();
    const merge = useStore.persist.getOptions().merge!;
    expect(initial.orientation).toBe("normal");
    expect(merge({ view: "flat" }, initial)).toMatchObject({ view: "flat", orientation: "normal" });
    expect(merge(migrateStore({}, 1), initial).orientation).toBe("normal");
    expect(merge({ orientation: "book-left" }, initial).orientation).toBe("book-left");
  });

  it("v1 → v2 adds default system settings and keeps the rest", () => {
    const v1 = { profile: { nickname: "Ann", color: 3, configured: true }, view: "flat" };
    const out = migrateStore(v1, 1);
    expect(out.profile).toEqual(v1.profile);
    expect(out.view).toBe("flat");
    expect(out.settings).toEqual(DEFAULT_SETTINGS);
  });
  it("keeps partial settings and fills the gaps", () => {
    const out = migrateStore({ settings: { brightness: 1, alarm: { hour: 6 } } }, 1);
    expect(out.settings).toEqual({ ...DEFAULT_SETTINGS, brightness: 1, alarm: { ...DEFAULT_SETTINGS.alarm, hour: 6 } });
  });

  it.each([2, 3])("preserves a validated charm array in a v%i save", (version) => {
    expect(migrateStore({ hardware: { charm: "cat", charms: ["heart", "unknown", "star", "heart", "cat"] } }, version).hardware)
      .toMatchObject({ charm: "heart", charms: ["heart", "star", "cat"] });
    expect(migrateStore({ hardware: { charm: "cat", charms: [] } }, version).hardware)
      .toMatchObject({ charm: null, charms: [] });
    expect(migrateStore({ hardware: { charm: "cat" } }, version).hardware)
      .toMatchObject({ charm: "cat", charms: ["cat"] });
  });
});
