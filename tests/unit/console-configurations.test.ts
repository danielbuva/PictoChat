import { describe, expect, it } from "vitest";
import { exportConfiguration, importConfiguration, readAppearance, snapshot } from "../../client/src/configurations/format";
import { cleanName } from "../../client/src/configurations/storage";
import type { Hardware } from "../../client/src/store/profile";

const appearance = { model: "lite", shell: "ice-blue", charms: ["star"], stickers: ["peach", "orbit"], strap: "blue" } as const;
describe("portable console configurations", () => {
  it("round-trips a whitelisted appearance without private or unrelated settings", async () => {
    const hardware = { ...appearance, shellByModel: { dsi: "pink" }, charm: "star", buttons: "default", stylus: "silver", nickname: "Private" };
    const json = exportConfiguration(snapshot(hardware as unknown as Hardware));
    expect(JSON.parse(json)).toEqual({ format: "dualscreen-console", version: 1, appearance });
    expect(await importConfiguration(new File([json], "local.json"))).toEqual(appearance);
  });
  it.each([
    { model: "constructor" }, { shell: "burgundy" }, { strap: "__proto__" },
    { stickers: ["cloud", "cloud"] }, { charms: ["star", "unknown"] },
    { charms: ["star", "cat", "heart", "strawberry"] }, { nickname: "Private" },
  ])("rejects invalid selections and unexpected fields", (patch) => {
    expect(() => readAppearance({ ...appearance, ...patch })).toThrow();
  });
  it("bounds file size and versions before importing", async () => {
    await expect(importConfiguration(new File([" ".repeat(16 * 1024 + 1)], "local.json"))).rejects.toThrow("16 KB");
    await expect(importConfiguration(new File([JSON.stringify({ format: "dualscreen-console", version: 3, appearance })], "local.json"))).rejects.toThrow("version");
  });
  it("round-trips a version 2 custom colour, bounded transforms and back-to-front order", async () => {
    const placement = { orbit: { x: 0.42, y: 0.63, rotation: -42, scale: 1.75 } };
    const custom = { ...appearance, shell: "#125ab9", stickers: ["orbit", "peach"], stickerPlacement: placement };
    const json = exportConfiguration(readAppearance(custom));
    expect(JSON.parse(json).version).toBe(2);
    expect(await importConfiguration(new File([json], "custom.json"))).toEqual(custom);
    expect(() => readAppearance(custom, 1)).toThrow();
    expect(() => readAppearance({ ...appearance, shell: "#125ab9" }, 1)).toThrow();
    for (const broken of [{ ...placement, cloud: placement.orbit }, { orbit: { ...placement.orbit, x: -1 } },
      { orbit: { ...placement.orbit, scale: Infinity } }, { orbit: { ...placement.orbit, rotation: 361 } },
      { orbit: { ...placement.orbit, artwork: "example" } }]) {
      expect(() => readAppearance({ ...custom, stickerPlacement: broken }, 2)).toThrow("placement");
    }
    expect(() => readAppearance({ ...custom, shell: "url(example)" }, 2)).toThrow("shell colour");
  });

  it("validates and normalizes local display names", () => {
    expect(cleanName("  Blue Lite ")).toBe("Blue Lite");
    expect(() => cleanName("  ")).toThrow();
    expect(() => cleanName("a".repeat(49))).toThrow();
  });
});
