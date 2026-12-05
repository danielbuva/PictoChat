import { useEffect, useSyncExternalStore } from "react";
import { useStore } from "../store/profile";

export type Appearance = "system" | "light" | "dark";
export type ThemeMode = "light" | "dark" | "oled";

/** Colours for the space around the console: page, table, grounding and bounce light. */
export interface ScenePalette {
  /** Page and canvas background; the table fades into it. */
  background: string;
  /** Table radial gradient, centre then mid stop (the edge is the background). */
  tableCentre: string;
  tableMid: string;
  /** Surface grain amplitude; zero keeps true-black pixels off on OLED. */
  grain: number;
  shadowColor: string;
  shadowOpacity: number;
  /** Hemisphere light: sky and ground (light bounced off the table). */
  sky: string;
  ground: string;
}

export const SCENE_PALETTES: Record<ThemeMode, ScenePalette> = {
  light: {
    background: "#d9d6cf", tableCentre: "#ebe8e2", tableMid: "#e2dfd8", grain: 5,
    shadowColor: "#2a2014", shadowOpacity: 0.14, sky: "#fffaf2", ground: "#bdb6aa",
  },
  dark: {
    background: "#1b1b1e", tableCentre: "#2b2b2f", tableMid: "#242427", grain: 4,
    shadowColor: "#000000", shadowOpacity: 0.32, sky: "#f3efe8", ground: "#3a3836",
  },
  // True black: every pixel outside the console is #000 so OLED panels switch them off.
  oled: {
    background: "#000000", tableCentre: "#000000", tableMid: "#000000", grain: 0,
    shadowColor: "#000000", shadowOpacity: 0, sky: "#f3efe8", ground: "#1a1918",
  },
};

const DARK_QUERY = "(prefers-color-scheme: dark)";

function subscribeSystem(cb: () => void) {
  if (typeof matchMedia === "undefined") return () => {};
  const mq = matchMedia(DARK_QUERY);
  mq.addEventListener("change", cb);
  return () => mq.removeEventListener("change", cb);
}

const systemDark = () => typeof matchMedia !== "undefined" && matchMedia(DARK_QUERY).matches;

/** Pure resolution of the user's choices (exported for tests). OLED only applies to dark. */
export function resolveTheme(appearance: Appearance, oled: boolean, prefersDark: boolean): ThemeMode {
  const dark = appearance === "dark" || (appearance === "system" && prefersDark);
  return dark ? (oled ? "oled" : "dark") : "light";
}

/** The theme currently in effect, following the OS when the appearance is "system". */
export function useThemeMode(): ThemeMode {
  const appearance = useStore((s) => s.appearance);
  const oled = useStore((s) => s.oled);
  const prefersDark = useSyncExternalStore(subscribeSystem, systemDark, () => false);
  return resolveTheme(appearance, oled, prefersDark);
}

/** Mirrors the theme onto <html data-theme> (CSS variables) and the browser's theme-color. */
export function useThemeDocument(mode: ThemeMode) {
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = mode;
    root.style.colorScheme = mode === "light" ? "light" : "dark";
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", SCENE_PALETTES[mode].background);
  }, [mode]);
}
