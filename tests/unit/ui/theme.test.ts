import { describe, expect, it } from "vitest";
import { resolveTheme, SCENE_PALETTES } from "../../../client/src/ui/theme";

describe("resolveTheme", () => {
  it("follows the device when set to system", () => {
    expect(resolveTheme("system", false, false)).toBe("light");
    expect(resolveTheme("system", false, true)).toBe("dark");
  });
  it("forces light or dark regardless of the device", () => {
    expect(resolveTheme("light", false, true)).toBe("light");
    expect(resolveTheme("dark", false, false)).toBe("dark");
  });
  it("applies OLED only when dark is in effect", () => {
    expect(resolveTheme("dark", true, false)).toBe("oled");
    expect(resolveTheme("system", true, true)).toBe("oled");
    expect(resolveTheme("system", true, false)).toBe("light");
    expect(resolveTheme("light", true, true)).toBe("light");
  });
  it("keeps the OLED space true black", () => {
    const p = SCENE_PALETTES.oled;
    expect([p.background, p.tableCentre, p.tableMid]).toEqual(["#000000", "#000000", "#000000"]);
    expect(p.grain).toBe(0);
  });
});
