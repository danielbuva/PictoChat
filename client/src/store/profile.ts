import { create } from "zustand";
import { persist } from "zustand/middleware";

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

export type ConsoleModel = "lite" | "phat" | "dsi" | "dsixl";

export interface Hardware {
  model: ConsoleModel;
  shell: string;
  buttons: string;
  stylus: string;
  charm: string | null;
  strap: string | null;
}

interface Store {
  profile: Profile;
  hardware: Hardware;
  view: "3d" | "flat";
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
      hardware: {
        model: "lite",
        shell: "polar-white",
        buttons: "default",
        stylus: "default",
        charm: null,
        strap: null,
      },
      view: "3d",
      setProfile: (p) => set((s) => ({ profile: { ...s.profile, ...p } })),
      setHardware: (h) => set((s) => ({ hardware: { ...s.hardware, ...h } })),
      setView: (view) => set({ view }),
    }),
    {
      name: "pictochat:v1",
      version: 1,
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
