import { afterEach, expect, it, vi } from "vitest";
import { startupPosterSpec } from "../../../client/src/hardware/startupPoster";
import type { Hardware } from "../../../client/src/store/profile";

const hardware: Hardware = {
  model: "lite", shell: "polar-white", shellByModel: {}, buttons: "default", stylus: "default",
  charm: null, charms: [], strap: null, stickers: [],
};

afterEach(() => vi.unstubAllGlobals());

it("invalidates the saved frame when only the geometry revision changes", () => {
  vi.stubGlobal("window", { innerHeight: 760 });
  vi.stubGlobal("innerHeight", 760);
  vi.stubGlobal("innerWidth", 1100);
  vi.stubGlobal("devicePixelRatio", 1);
  vi.stubGlobal("document", { querySelectorAll: () => [] });
  const key = () => startupPosterSpec(hardware, "normal", "light", true, "play").key;
  vi.stubGlobal("__GEOMETRY_SOURCE__", "previous");
  const previous = key();
  vi.stubGlobal("__GEOMETRY_SOURCE__", "current");
  expect(key()).not.toBe(previous);
  vi.stubGlobal("__GEOMETRY_SOURCE__", "previous");
  expect(key()).toBe(previous);
});

it("uses a centre crop only for a matching canvas height, HUD and whole-pixel alignment", () => {
  vi.stubGlobal("window", { innerHeight: 600 });
  vi.stubGlobal("innerHeight", 600);
  vi.stubGlobal("devicePixelRatio", 1);
  vi.stubGlobal("__GEOMETRY_SOURCE__", "current");
  const hud = { top: 12, height: 106, bottom: 118 };
  const footer = { top: 579, height: 13, bottom: 592 };
  vi.stubGlobal("document", { querySelectorAll: () => [hud, footer].map(r => ({ getBoundingClientRect: () => r })) });
  const url = () => startupPosterSpec(hardware, "normal", "light", true, "play").stock;
  vi.stubGlobal("innerWidth", 800);
  expect(url()).toMatch(/lite-860x600\.webp$/);
  vi.stubGlobal("innerWidth", 801);
  expect(url()).toBeUndefined();
  vi.stubGlobal("innerWidth", 400);
  expect(url()).toBeUndefined();
  vi.stubGlobal("innerWidth", 862);
  expect(url()).toBeUndefined();
  vi.stubGlobal("innerWidth", 800);
  hud.bottom--;
  expect(url()).toBeUndefined();
});
