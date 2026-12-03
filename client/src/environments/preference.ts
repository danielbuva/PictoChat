import { create } from "zustand";

export type Room = "minimal" | "desk" | "bedroom";
export type Daylight = "day" | "sunset" | "night";
export type RoomPreference = { room: Room; daylight: Daylight };
const key = "pictochat:environment";
const defaults: RoomPreference = { room: "minimal", daylight: "day" };

function read(): RoomPreference {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "null");
    return {
      room: saved?.room === "desk" || saved?.room === "bedroom" ? saved.room : "minimal",
      daylight: saved?.daylight === "sunset" || saved?.daylight === "night" ? saved.daylight : "day",
    };
  } catch { return defaults; }
}

export const useRoom = create<RoomPreference & { failed: boolean; attempt: number }>(() => ({ ...read(), failed: false, attempt: 0 }));
export function setRoom(patch: Partial<RoomPreference>) {
  const { room, daylight } = useRoom.getState();
  const next = { room, daylight, ...patch };
  useRoom.setState(next.room === room ? next : { ...next, failed: false });
  try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* Keep the session choice if storage is unavailable. */ }
}
