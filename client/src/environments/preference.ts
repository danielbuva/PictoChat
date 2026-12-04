import { create } from "zustand";

export const ROOMS = ["minimal", "desk", "bedroom", "none"] as const;
export type Room = typeof ROOMS[number];
export function hasRoomLighting(room: Room): room is "desk" | "bedroom" {
  return room === "desk" || room === "bedroom";
}
export type Daylight = "day" | "sunset" | "night";
export type RoomPreference = { room: Room; daylight: Daylight };
export const ROOM_PREFERENCE_KEY = "dualscreen:environment";
const defaults: RoomPreference = { room: "minimal", daylight: "day" };

function read(): RoomPreference {
  try {
    const saved = JSON.parse(localStorage.getItem(ROOM_PREFERENCE_KEY) ?? "null");
    return {
      room: ROOMS.find(room => room === saved?.room) ?? defaults.room,
      daylight: saved?.daylight === "sunset" || saved?.daylight === "night" ? saved.daylight : "day",
    };
  } catch { return defaults; }
}

export const useRoom = create<RoomPreference & { failed: boolean; attempt: number }>(() => ({ ...read(), failed: false, attempt: 0 }));
export function setRoom(patch: Partial<RoomPreference>) {
  const { room, daylight } = useRoom.getState();
  const next = { room, daylight, ...patch };
  useRoom.setState(next.room === room ? next : { ...next, failed: false });
  try { localStorage.setItem(ROOM_PREFERENCE_KEY, JSON.stringify(next)); } catch { /* Keep the session choice if storage is unavailable. */ }
}
