import { afterEach, expect, it, vi } from "vitest";
import { posterLayout } from "../../../client/src/hardware/posterLayout";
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
  vi.stubGlobal("document", { querySelector: () => null, querySelectorAll: () => [] });
  const key = () => startupPosterSpec(hardware, "normal", "light", true, "play").key;
  vi.stubGlobal("__GEOMETRY_SOURCE__", "previous");
  const previous = key();
  vi.stubGlobal("__GEOMETRY_SOURCE__", "current");
  expect(key()).not.toBe(previous);
  vi.stubGlobal("__GEOMETRY_SOURCE__", "previous");
  expect(key()).toBe(previous);
});

it("uses a centre crop with enough HUD clearance and whole-pixel alignment", () => {
  vi.stubGlobal("window", { innerHeight: 600 });
  vi.stubGlobal("innerHeight", 600);
  vi.stubGlobal("devicePixelRatio", 1);
  vi.stubGlobal("__GEOMETRY_SOURCE__", "current");
  const hud = { top: 12, height: 106, bottom: 118 };
  const footer = { top: 579, height: 13, bottom: 592 };
  vi.stubGlobal("document", {
    querySelector: () => null,
    querySelectorAll: () => [hud, footer].map(r => ({ getBoundingClientRect: () => r })),
  });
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
  hud.bottom -= 30;
  expect(url()).toBeUndefined();
});

it("uses the same authored desktop insets for a nearby HUD and the live camera", () => {
  vi.stubGlobal("window", { innerHeight: 600 });
  vi.stubGlobal("innerHeight", 600);
  vi.stubGlobal("innerWidth", 800);
  vi.stubGlobal("devicePixelRatio", 1);
  vi.stubGlobal("__GEOMETRY_SOURCE__", "current");
  const hud = { top: 12, height: 99, bottom: 111 };
  const footer = { top: 580, height: 12, bottom: 592 };
  vi.stubGlobal("document", {
    querySelector: () => null,
    querySelectorAll: () => [hud, footer].map(r => ({ getBoundingClientRect: () => r })),
  });
  const getSpec = () => startupPosterSpec(hardware, "normal", "light", true, "play");
  expect(posterLayout("lite").insets).toEqual({ top: 124, bottom: 29, side: 14 });
  const padded = getSpec();
  expect(padded.stock).toMatch(/lite-860x600-wk\.webp$/);

  hud.bottom = 114;
  footer.top = 579;
  expect(getSpec()).toEqual(padded);

  hud.bottom = 119;
  expect(posterLayout("lite").insets.top).toBe(129);
  expect(getSpec().stock).toBeUndefined();
});

it("keeps the camera insets relative to the 3D shell as the short viewport scrolls", () => {
  vi.stubGlobal("window", { innerHeight: 256 });
  vi.stubGlobal("innerHeight", 256);
  vi.stubGlobal("innerWidth", 320);
  let scroll = 0;
  vi.stubGlobal("document", {
    querySelector: () => ({ getBoundingClientRect: () => ({ height: 440, top: -scroll }) }),
    querySelectorAll: () => [{ top: 12, height: 159 }, { top: 406, height: 13 }].map(({ top, height }) => ({
      getBoundingClientRect: () => ({ top: top - scroll, height, bottom: top + height - scroll }),
    })),
  });
  expect(posterLayout("lite").insets).toEqual({ top: 181, bottom: 42, side: 14 });
  scroll = 165;
  expect(posterLayout("lite").insets).toEqual({ top: 181, bottom: 42, side: 14 });
});
