import { describe, expect, it } from "vitest";
import { exportConfiguration, importConfiguration, readAppearance, snapshot } from "../../client/src/configurations/format";
import { cleanName } from "../../client/src/configurations/storage";
import type { Hardware } from "../../client/src/store/profile";

const appearance = { model: "lite", shell: "ice-blue", charms: ["star"], stickers: ["peach", "orbit"], strap: "blue" } as const;
describe("portable console configurations", () => {
  it("round-trips a whitelisted appearance without private or unrelated settings", async () => {
    const hardware = { ...appearance, shellByModel: { dsi: "pink" }, charm: "star", buttons: "default", stylus: "silver", nickname: "Private" };
    const json = exportConfiguration(snapshot(hardware as unknown as Hardware));
    expect(JSON.parse(json)).toEqual({ format: "pictochat-console", version: 1, appearance });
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
    await expect(importConfiguration(new File([JSON.stringify({ format: "pictochat-console", version: 2, appearance })], "local.json"))).rejects.toThrow("version");
  });
  it("validates and normalizes local display names", () => {
    expect(cleanName("  Blue Lite ")).toBe("Blue Lite");
    expect(() => cleanName("  ")).toThrow();
    expect(() => cleanName("a".repeat(49))).toThrow();
  });
});
