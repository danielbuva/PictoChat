import { afterEach, expect, it, vi } from "vitest";
import { parseSettings, snapshotSettings, writeSettings } from "../../client/src/backup/settings";
import { GRAPHICS_KEY } from "../../client/src/graphics/policy";
import { readBindings } from "../../client/src/input/bindings";
import { useStore } from "../../client/src/store/profile";

const PROFILE_KEY = "pictochat:v1";
const CONTROLS_KEY = "pictochat:controls";

function useStorage(initial: [string, string][] = []) {
  const values = new Map(initial);
  const storage = {
    getItem: vi.fn((key: string) => values.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => { values.set(key, value); }),
    removeItem: vi.fn((key: string) => { values.delete(key); }),
  };
  vi.stubGlobal("localStorage", storage);
  return { values, storage };
}

afterEach(() => vi.unstubAllGlobals());

it("includes migrated profile defaults when an old local profile omits fields", async () => {
  const { values } = useStorage([[PROFILE_KEY, JSON.stringify({ version: 1, state: { profile: { nickname: "Old", color: 2 } } })]]);
  const previous = useStore.getState();
  try {
    await useStore.persist.rehydrate();
    expect(snapshotSettings()).toMatchObject({
      profile: { nickname: "Old", color: 2, message: "", birthMonth: 1, birthDay: 1, configured: false },
      settings: { brightness: 3, alarm: { enabled: false, hour: 7, minute: 0 } },
    });
    expect(JSON.parse(values.get(PROFILE_KEY)!).version).toBe(4);
  } finally {
    useStore.setState(previous, true);
  }
});

it("projects only known local settings and rejects invalid bindings and graphics values", () => {
  const settings = snapshotSettings();
  const supplied = {
    ...settings,
    guestToken: "must stay out of the backup",
    profile: { ...settings.profile, resume: "must stay out of the backup" },
    hardware: { ...settings.hardware, shellByModel: { ...settings.hardware.shellByModel, unknown: "shell" } },
    graphics: { ...settings.graphics, overrides: { ...settings.graphics.overrides, url: "/invite" } },
  };
  expect(parseSettings(supplied)).toEqual(settings);
  expect(() => parseSettings({ ...settings, controls: { ...settings.controls,
    gamepad: { ...settings.controls.gamepad, A: settings.controls.gamepad.B },
  } })).toThrow("Invalid controller bindings");
  expect(() => parseSettings({ ...settings, graphics: { preset: "low", overrides: { fps: 90 } } })).toThrow("Invalid graphics override");
  expect(() => parseSettings({ ...settings, hardware: { ...settings.hardware, shellByModel: { dsi: "polar-white" } } }))
    .toThrow("Invalid remembered shell");
});

it("writes the active app storage formats without touching unrelated data and can be retried", () => {
  const { values, storage } = useStorage([["pictochat:unrelated", "unchanged"]]);
  const settings = snapshotSettings();
  writeSettings(settings);
  const { controls, graphics, ...state } = settings;
  expect(JSON.parse(values.get(PROFILE_KEY)!)).toEqual({ version: 4, state });
  expect(readBindings()).toEqual(controls);
  expect(JSON.parse(values.get(GRAPHICS_KEY)!)).toEqual(graphics);
  expect(values.get("pictochat:unrelated")).toBe("unchanged");
  storage.setItem.mockClear();
  writeSettings(settings);
  expect(storage.setItem).not.toHaveBeenCalled();
});

it("rolls back changes already made when a later storage write fails", () => {
  const { values, storage } = useStorage([[PROFILE_KEY, "original"]]);
  storage.setItem.mockImplementation((key, value) => {
    if (key === GRAPHICS_KEY) throw new Error("quota");
    values.set(key, value);
  });
  expect(() => writeSettings(snapshotSettings())).toThrow("Device settings could not be saved.");
  expect([...values]).toEqual([[PROFILE_KEY, "original"]]);
});
