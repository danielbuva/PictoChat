import { create } from "zustand";
import { persist } from "zustand/middleware";
import { DEFAULT_SHELL, isShellForModel } from "../hardware/palettes";

/** DS system "user settings" — persisted locally, never sent anywhere except nickname+colour to the chat server. */
export interface Profile {
  nickname: string;
  color: number;
  message: string;
  birthMonth: number;
  birthDay: number;
  /** Whether the first-boot nickname setup has been completed. */
  configured: boolean;
}

/** Personal message max length (firmware limit). */
export const MESSAGE_MAX = 26;

/** Console-wide system settings (not part of the user's public profile). */
export interface SystemSettings {
  /** Backlight level 0..3 (DS Lite has four levels). */
  brightness: number;
  /** Virtual clock = real time + this offset (ms). Set via Settings → Clock. */
  clockOffsetMs: number;
  alarm: { enabled: boolean; hour: number; minute: number };
}

export const DEFAULT_SETTINGS: SystemSettings = {
  brightness: 3,
  clockOffsetMs: 0,
  alarm: { enabled: false, hour: 7, minute: 0 },
};

export type ConsoleModel = "lite" | "phat" | "dsi" | "dsixl";

export interface Hardware {
  model: ConsoleModel;
  shell: string;
  shellByModel: Partial<Record<ConsoleModel, string>>;
  buttons: string;
  stylus: string;
  charm: string | null;
  strap: string | null;
}

const DEFAULT_HARDWARE: Hardware = {
  model: "lite",
  shell: DEFAULT_SHELL.lite,
  shellByModel: {},
  buttons: "default",
  stylus: "default",
  charm: null,
  strap: null,
};

function updateHardware(current: Hardware, patch: Partial<Hardware>): Hardware {
  const model = patch.model ?? current.model;
  const shellByModel = { ...current.shellByModel, [current.model]: current.shell, ...patch.shellByModel };
  const preferred = patch.shell ?? shellByModel[model];
  const shell = isShellForModel(model, preferred) ? preferred : DEFAULT_SHELL[model];
  return { ...current, ...patch, model, shell, shellByModel: { ...shellByModel, [model]: shell } };
}

interface Store {
  profile: Profile;
  hardware: Hardware;
  settings: SystemSettings;
  view: "3d" | "flat";
  setSettings(p: Partial<SystemSettings>): void;
  setProfile(p: Partial<Profile>): void;
  setHardware(h: Partial<Hardware>): void;
  setView(v: "3d" | "flat"): void;
}

const randomName = () => "Player" + Math.floor(Math.random() * 90 + 10);

export const useStore = create<Store>()(
  persist(
    (set) => ({
      profile: {
        nickname: randomName(),
        color: Math.floor(Math.random() * 16),
        message: "",
        birthMonth: 1,
        birthDay: 1,
        configured: false,
      },
      hardware: DEFAULT_HARDWARE,
      settings: DEFAULT_SETTINGS,
      view: "3d",
      setSettings: (p) => set((s) => ({ settings: { ...s.settings, ...p } })),
      setProfile: (p) => set((s) => ({ profile: { ...s.profile, ...p } })),
      setHardware: (h) => set((s) => ({ hardware: updateHardware(s.hardware, h) })),
      setView: (view) => set({ view }),
    }),
    {
      name: "pictochat:v1",
      version: 3,
      migrate: (persisted, version) => migrateStore(persisted, version) as unknown as Store,
      storage: {
        getItem: (k) => {
          try {
            const v = localStorage.getItem(k);
            return v ? JSON.parse(v) : null;
          } catch {
            return null;
          }
        },
        setItem: (k, v) => {
          try {
            localStorage.setItem(k, JSON.stringify(v));
          } catch {}
        },
        removeItem: (k) => {
          try {
            localStorage.removeItem(k);
          } catch {}
        },
      },
    },
  ),
);

/** Pure persisted-state migration (exported for tests). */
export function migrateStore(persisted: unknown, version: number): Record<string, unknown> {
  const st = { ...((persisted as Record<string, unknown>) ?? {}) };
  if (version < 2) {
    const prev = (st.settings ?? {}) as Partial<SystemSettings>;
    st.settings = { ...DEFAULT_SETTINGS, ...prev, alarm: { ...DEFAULT_SETTINGS.alarm, ...(prev.alarm ?? {}) } };
  }
  if (version < 3) {
    const prev = (st.hardware ?? {}) as Partial<Hardware>;
    const model = prev.model && Object.hasOwn(DEFAULT_SHELL, prev.model) ? prev.model : DEFAULT_HARDWARE.model;
    const shell = isShellForModel(model, prev.shell) ? prev.shell : DEFAULT_SHELL[model];
    // Earlier builds rendered Lite colours even when a different model was stored.
    const lite = isShellForModel("lite", prev.shell) ? { lite: prev.shell } : {};
    st.hardware = { ...DEFAULT_HARDWARE, ...prev, model, shell, shellByModel: { ...lite, [model]: shell } };
  }
  return st;
}
