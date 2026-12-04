import { create } from "zustand";

export type Room = "minimal" | "desk" | "bedroom" | "none";
export function hasRoomLighting(room: unknown): room is "desk" | "bedroom" {
  return room === "desk" || room === "bedroom";
}
export type Daylight = "day" | "sunset" | "night";
export type RoomPreference = { room: Room; daylight: Daylight };
export const ROOM_PREFERENCE_KEY = "dualscreen:environment";
const defaults: RoomPreference = { room: "minimal", daylight: "day" };

function read(): RoomPreference {
  try {
    const { room, daylight } = JSON.parse(localStorage.getItem(ROOM_PREFERENCE_KEY) ?? "{}");
    return {
      room: hasRoomLighting(room) || room === "none" ? room : defaults.room,
      daylight: daylight === "sunset" || daylight === "night" ? daylight : "day",
    };
  } catch { return defaults; }
}

export const useRoom = create<RoomPreference & { failed: boolean; attempt: number }>(() => ({ ...read(), failed: false, attempt: 0 }));
export function setRoom(patch: Partial<RoomPreference>) {
  const { room, daylight, failed } = useRoom.getState();
  const next = { room, daylight, ...patch };
  useRoom.setState({ ...next, failed: failed && next.room === room });
  try { localStorage.setItem(ROOM_PREFERENCE_KEY, JSON.stringify(next)); } catch { /* Keep the session choice if storage is unavailable. */ }
}
