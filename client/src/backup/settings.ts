import { sanitizeNickname, sanitizeProfileMessage, validColor } from "@dualscreen/shared";
import { readAppearance } from "../configurations/format";
import { HARDWARE_FEEDBACK_KEY } from "../device/keys";
import { ROOM_PREFERENCE_KEY, useRoom, type RoomPreference } from "../environments/preference";
import { GRAPHICS_KEY, OPTIONS, PRESETS, readPreferences, type Preferences } from "../graphics/policy";
import { useGraphics } from "../graphics/store";
import { DS_BUTTONS, GAMEPAD_BUTTON_COUNT, KEYBOARD_SLOTS, isBindableKey, useControls } from "../input/bindings";
import { MODEL_NAMES, isCustomShell, isShellForModel } from "../hardware/palettes";
import type { Orientation } from "../orientation";
import type { Appearance } from "../ui/theme";
import { useStore, type ConsoleModel, type Hardware, type Profile, type SystemSettings } from "../store/profile";

type Controls = Pick<ReturnType<typeof useControls.getState>, "keyboard" | "gamepad">;

export interface BackupSettings {
  profile: Profile;
  settings: SystemSettings;
  hardware: Hardware;
  view: "3d" | "flat";
  orientation: Orientation;
  appearance: Appearance;
  oled: boolean;
  controls: Controls;
  graphics: Preferences;
  /** Archives from before environments keep the current room on restore. */
  environment?: RoomPreference;
  hardwareFeedback?: "on" | "off";
}

function record(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error(`Invalid ${label} in backup.`);
  return value as Record<string, unknown>;
}

function boolean(value: unknown, label: string) {
  if (typeof value !== "boolean") throw new Error(`Invalid ${label} in backup.`);
  return value;
}

function integer(value: unknown, min: number, max: number, label: string) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`Invalid ${label} in backup.`);
  }
  return value;
}

function option<T extends string>(value: unknown, choices: readonly T[], label: string): T {
  const selected = choices.find((choice) => choice === value);
  if (selected === undefined) throw new Error(`Invalid ${label} in backup.`);
  return selected;
}

function parseProfile(value: unknown): Profile {
  const raw = record(value, "profile");
  const nickname = sanitizeNickname(raw.nickname);
  const message = sanitizeProfileMessage(raw.message);
  if (nickname === null || message === null || !validColor(raw.color)) throw new Error("Invalid profile in backup.");
  return { nickname, message, color: raw.color, configured: boolean(raw.configured, "profile setup status"),
    birthMonth: integer(raw.birthMonth, 1, 12, "birth month"), birthDay: integer(raw.birthDay, 1, 31, "birth day") };
}

function parseSystem(value: unknown): SystemSettings {
  const raw = record(value, "system settings");
  const alarm = record(raw.alarm, "alarm");
  const clockOffsetMs = integer(raw.clockOffsetMs, Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER, "console clock");
  if (!Number.isFinite(new Date(Date.now() + clockOffsetMs).getTime())) throw new Error("Invalid console clock in backup.");
  return { brightness: integer(raw.brightness, -1, 3, "screen brightness"),
    ...(raw.originalDisplayLight === undefined ? {} : { originalDisplayLight: boolean(raw.originalDisplayLight, `${MODEL_NAMES.phat} display light`) }),
    clockOffsetMs, alarm: {
    enabled: boolean(alarm.enabled, "alarm state"), hour: integer(alarm.hour, 0, 23, "alarm hour"),
    minute: integer(alarm.minute, 0, 59, "alarm minute"),
  } };
}

function parseHardware(value: unknown): Hardware {
  const raw = record(value, "console hardware");
  const placement = raw.stickerPlacement ?? (isCustomShell(raw.shell) ? {} : undefined);
  const appearance = readAppearance({
    model: raw.model, shell: raw.shell, charms: raw.charms, stickers: raw.stickers, strap: raw.strap,
    ...(placement !== undefined ? { stickerPlacement: placement } : {}),
  });
  const savedShells = record(raw.shellByModel, "remembered shells");
  const shellByModel: Hardware["shellByModel"] = {};
  for (const model of Object.keys(MODEL_NAMES) as ConsoleModel[]) {
    if (!Object.hasOwn(savedShells, model)) continue;
    const shell = savedShells[model];
    if (!isShellForModel(model, shell)) throw new Error("Invalid remembered shell in backup.");
    shellByModel[model] = shell;
  }
  const { buttons, stylus } = raw;
  if (typeof buttons !== "string" || !buttons || buttons.length > 64 || typeof stylus !== "string" || !stylus || stylus.length > 64) {
    throw new Error("Invalid console trim in backup.");
  }
  return { ...appearance, buttons, stylus, shellByModel, charm: appearance.charms[0] ?? null };
}

function bindingMap<K extends string, V>(value: unknown, keys: K[], valid: (input: unknown) => input is V, label: string): Record<K, V> {
  const raw = record(value, label);
  const used = new Set<V>();
  const bindings = keys.map((key) => {
    const binding = raw[key];
    if (!valid(binding) || used.has(binding)) throw new Error(`Invalid ${label} in backup.`);
    used.add(binding);
    return [key, binding] as const;
  });
  return Object.fromEntries(bindings) as Record<K, V>;
}

function parseControls(value: unknown): Controls {
  const raw = record(value, "controls");
  return {
    keyboard: bindingMap(raw.keyboard, KEYBOARD_SLOTS, isBindableKey, "keyboard bindings"),
    gamepad: bindingMap(raw.gamepad, DS_BUTTONS,
      (n): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0 && n < GAMEPAD_BUTTON_COUNT, "controller bindings"),
  };
}

function parseGraphics(value: unknown): Preferences {
  const raw = record(value, "graphics settings");
  const preset = option(raw.preset, PRESETS, "graphics preset");
  const saved = record(raw.overrides, "graphics overrides");
  const known = Object.fromEntries(Object.keys(OPTIONS).filter((key) => Object.hasOwn(saved, key)).map((key) => [key, saved[key]]));
  const parsed = readPreferences({ preset, overrides: known });
  if (Object.keys(parsed.overrides).length !== Object.keys(known).length) throw new Error("Invalid graphics override in backup.");
  return parsed;
}

/** Projects validated device settings into the backup's allowlisted shape. */
export function parseSettings(value: unknown): BackupSettings {
  const raw = record(value, "device settings");
  const environment = raw.environment === undefined ? undefined : record(raw.environment, "environment");
  return {
    ...(raw.hardwareFeedback === undefined ? {} : {
      hardwareFeedback: option(raw.hardwareFeedback, ["on", "off"] as const, "hardware feedback"),
    }),
    ...(environment ? { environment: {
      room: option(environment.room, ["minimal", "desk", "bedroom", "none"], "room"),
      daylight: option(environment.daylight, ["day", "sunset", "night"], "room lighting"),
    } } : {}),
    profile: parseProfile(raw.profile), settings: parseSystem(raw.settings), hardware: parseHardware(raw.hardware),
    view: option(raw.view, ["3d", "flat"], "console view"),
    orientation: option(raw.orientation, ["normal", "book-right", "book-left"], "screen orientation"),
    appearance: option(raw.appearance, ["system", "light", "dark"], "appearance"), oled: boolean(raw.oled, "OLED setting"),
    controls: parseControls(raw.controls), graphics: parseGraphics(raw.graphics),
  };
}

export function snapshotSettings(): BackupSettings {
  const active = useStore.getState();
  const initial = useStore.getInitialState();
  return parseSettings({ ...active,
    profile: { ...initial.profile, ...active.profile },
    settings: { ...initial.settings, ...active.settings, alarm: { ...initial.settings.alarm, ...active.settings.alarm } },
    hardwareFeedback: globalThis.localStorage?.getItem(HARDWARE_FEEDBACK_KEY) === "off" ? "off" : "on",
    controls: useControls.getState(), graphics: useGraphics.getState().prefs, environment: useRoom.getState(),
  });
}

/** Save the active store formats for the next reload, or throw if storage rejects the update. */
export function writeSettings(settings: BackupSettings): void {
  const { controls, graphics, environment, hardwareFeedback, ...state } = parseSettings(settings);
  const profileStore = useStore.persist.getOptions();
  const entries: [string, string][] = [
    [profileStore.name ?? "dualscreen:v1", JSON.stringify({ state, version: profileStore.version })],
    ["dualscreen:controls", JSON.stringify({ version: 1, ...controls })],
    [GRAPHICS_KEY, JSON.stringify(graphics)],
  ];
  if (environment) entries.push([ROOM_PREFERENCE_KEY, JSON.stringify(environment)]);
  if (hardwareFeedback) entries.push([HARDWARE_FEEDBACK_KEY, hardwareFeedback]);
  const written: { key: string; value: string; previous: string | null }[] = [];
  try {
    for (const [key, value] of entries) {
      const previous = localStorage.getItem(key);
      if (previous === value) continue;
      localStorage.setItem(key, value);
      written.push({ key, value, previous });
    }
  } catch (cause) {
    let restored = true;
    for (const { key, value, previous } of written.reverse()) {
      try {
        // Preserve a concurrent write by another tab.
        if (localStorage.getItem(key) !== value) continue;
        if (previous === null) localStorage.removeItem(key);
        else localStorage.setItem(key, previous);
      } catch { restored = false; }
    }
    throw new Error(restored ? "Device settings could not be saved." : "Device settings were only partially restored.", { cause });
  }
}
