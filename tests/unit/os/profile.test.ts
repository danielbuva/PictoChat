import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, migrateStore } from "../../../client/src/store/profile";

describe("persisted store migration", () => {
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
});
