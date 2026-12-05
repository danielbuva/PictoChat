import { create } from "zustand";
import { ZOOM_SPEED_KEY } from "../device/keys";

export const ZOOM_SPEEDS = [0.5, 0.8, 1, 1.3] as const;
type ZoomSpeed = typeof ZOOM_SPEEDS[number];

function readSpeed(): ZoomSpeed {
  try {
    const saved = Number(localStorage.getItem(ZOOM_SPEED_KEY));
    return ZOOM_SPEEDS.find(speed => speed === saved) ?? 0.8;
  } catch {
    return 0.8;
  }
}

export const useZoomSpeed = create(() => ({ speed: readSpeed() }));

export function saveZoomSpeed(value: number) {
  const speed = ZOOM_SPEEDS.find(option => option === value);
  if (speed === undefined) return;
  try { localStorage.setItem(ZOOM_SPEED_KEY, String(speed)); } catch { /* The session choice still applies. */ }
  useZoomSpeed.setState({ speed });
}
