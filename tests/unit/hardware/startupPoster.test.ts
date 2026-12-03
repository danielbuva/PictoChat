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
