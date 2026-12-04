import { afterEach, expect, it, vi } from "vitest";
import { parseSettings, snapshotSettings, writeSettings } from "../../client/src/backup/settings";
import { HARDWARE_FEEDBACK_KEY } from "../../client/src/device/keys";
import { ROOM_PREFERENCE_KEY } from "../../client/src/environments/preference";
import { GRAPHICS_KEY } from "../../client/src/graphics/policy";
import { readBindings } from "../../client/src/input/bindings";
import { useStore } from "../../client/src/store/profile";

const PROFILE_KEY = "dualscreen:v1";
const CONTROLS_KEY = "dualscreen:controls";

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
    expect(JSON.parse(values.get(PROFILE_KEY)!).version).toBe(useStore.persist.getOptions().version);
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
  const dim = { ...settings, settings: { ...settings.settings, brightness: -1 } };
  expect(parseSettings(dim)).toEqual(dim);
  expect(() => parseSettings({ ...dim, settings: { ...dim.settings, brightness: -2 } })).toThrow("screen brightness");
  expect(() => parseSettings({ ...settings, controls: { ...settings.controls,
    gamepad: { ...settings.controls.gamepad, A: settings.controls.gamepad.B },
  } })).toThrow("Invalid controller bindings");
  expect(() => parseSettings({ ...settings, graphics: { preset: "low", overrides: { fps: 90 } } })).toThrow("Invalid graphics override");
  expect(() => parseSettings({ ...settings, hardware: { ...settings.hardware, shellByModel: { dsi: "polar-white" } } }))
    .toThrow("Invalid remembered shell");
});

it("writes the active app storage formats without touching unrelated data and can be retried", () => {
  const { values, storage } = useStorage([["dualscreen:unrelated", "unchanged"]]);
  const settings = snapshotSettings();
  writeSettings(settings);
  const { controls, graphics, environment, hardwareFeedback, ...state } = settings;
  expect(JSON.parse(values.get(PROFILE_KEY)!)).toEqual({ version: useStore.persist.getOptions().version, state });
  expect(readBindings()).toEqual(controls);
  expect(JSON.parse(values.get(ROOM_PREFERENCE_KEY)!)).toEqual(environment);
  expect(values.get(HARDWARE_FEEDBACK_KEY)).toBe(hardwareFeedback);
  expect(JSON.parse(values.get(GRAPHICS_KEY)!)).toEqual(graphics);
  expect(values.get("dualscreen:unrelated")).toBe("unchanged");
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

it("preserves custom shells, valid sticker placements and environment choices", () => {
  const { values } = useStorage();
  const snapshot = snapshotSettings();
  const stickerPlacement = { orbit: { x: 0.2, y: 0.5, rotation: -18, scale: 1.25 } };
  const settings = parseSettings({
    ...snapshot,
    hardware: { ...snapshot.hardware, shell: "#1a5276", stickers: ["orbit"], stickerPlacement },
    environment: { room: "desk", daylight: "sunset", failed: true },
  });
  writeSettings(settings);
  expect(JSON.parse(values.get(PROFILE_KEY)!).state.hardware).toMatchObject({ shell: "#1a5276", stickerPlacement });
  expect(JSON.parse(values.get(ROOM_PREFERENCE_KEY)!)).toEqual({ room: "desk", daylight: "sunset" });
  expect(() => parseSettings({ ...settings, environment: { room: "other", daylight: "day" } })).toThrow("Invalid room");
  expect(() => parseSettings({ ...settings, hardware: {
    ...settings.hardware, stickerPlacement: { orbit: { ...stickerPlacement.orbit, scale: 3 } },
  } })).toThrow("Invalid sticker placement.");
});

it("preserves the environment preference when restoring an earlier archive", () => {
  const earlier = snapshotSettings();
  delete earlier.environment;
  delete earlier.hardwareFeedback;
  const room = JSON.stringify({ room: "bedroom", daylight: "night" });
  const { values } = useStorage([[ROOM_PREFERENCE_KEY, room], [HARDWARE_FEEDBACK_KEY, "off"]]);
  writeSettings(earlier);
  expect(values.get(ROOM_PREFERENCE_KEY)).toBe(room);
  expect(values.get(HARDWARE_FEEDBACK_KEY)).toBe("off");
});

it("accepts a floorless environment in a device archive", () => {
  const settings = snapshotSettings();
  const environment = { room: "none", daylight: "sunset" };
  expect(parseSettings({ ...settings, environment }).environment).toEqual(environment);
});

it("restores the original display light independently and accepts older backups without it", async () => {
  useStorage();
  const previous = useStore.getState();
  const old = snapshotSettings();
  const settings = { ...old.settings, brightness: -1 };
  try {
    for (const choice of [false, true, undefined]) {
      const stored = choice === undefined ? settings : { ...settings, originalDisplayLight: choice };
      writeSettings({ ...old, settings: stored });
      await useStore.persist.rehydrate();
      expect(snapshotSettings().settings).toEqual(stored);
    }
    expect(() => parseSettings({ ...old, settings: { ...settings, originalDisplayLight: 0 } })).toThrow("DualScreen display light");
  } finally {
    useStore.setState(previous, true);
  }
});
