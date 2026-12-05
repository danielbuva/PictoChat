import { isPublicReportReason, sanitizeNickname, validColor, type PublicReportReason } from "../src/index";

const BACKEND_TIMEOUT = 2_500;

export const HEX_SECRET = /^[a-f0-9]{64}$/;

export type Room = "public:lobby" | "public:sketch";
export type Member = { guestId: string; nickname: string; color: number };
export type Drawing = { w: number; h: number; data: string; text?: string };
export type Preference = { targetGuestId: string; muted: boolean; blocked: boolean };

export type SafetyFrame = (Preference & { t: "preference"; id: string }) |
  { t: "report"; id: string; targetGuestId: string; drawingId?: string; reason: PublicReportReason };
export type Discovery = { rulesVersion: number; rooms: { id: Room; name: string }[] };
export type Entry = { drawingId: string; author: Member; drawing: Drawing; expiresAt: number };
export type Recorded = Omit<Entry, "drawing"> & { audience: string[]; duplicate: boolean; evictedId?: string };
export type Lease = { credential: string; lease: string };
export type Hello = { room: Room; nickname: string; color: number; rulesVersion: number; credential?: string; ageConfirmed?: boolean; turnstileToken?: string };
export interface Backend {
  erase: { args: { credential: string }; result: { guestId: string | null } };
  discover: { args: Record<string, never>; result: Discovery };
  preferences: { args: { credential: string }; result: Preference[] };
  preference: { args: { credential: string } & Preference; result: null };
  report: { args: Lease & Omit<Extract<SafetyFrame, { t: "report" }>, "t" | "id">; result: null };
  appeal: { args: { credential: string; message: string; requestId: string }; result: null };
  alerts: { args: { lease: string }; result: { kind: "child_safety" | "digest"; ids: string[]; count: number } | null };
  "ack-alert": { args: { lease: string; ids: string[] }; result: null };
  visibility: { args: Record<string, never>; result: number };
  enroll: { args: { credential: string; cohort: string; cohortKnown: boolean }; result: { guestId: string } };
  join: { args: Lease & Pick<Hello, "room" | "nickname" | "color" | "rulesVersion"> &
    { cohort: string; cohortKnown: boolean; enroll?: boolean }; result: Member };
  leave: { args: Lease; result: null };
  heartbeat: { args: Lease; result: null };
  replay: { args: Lease; result: Entry[] };
  drawing: { args: Lease & { eventId: string; drawing: Drawing }; result: Recorded };
}

export class RelayError extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isId(value: unknown): value is string {
  return typeof value === "string" && /^[a-z0-9]{8,64}$/.test(value);
}

export function isMember(value: unknown) {
  return isObject(value) && isId(value.guestId) && typeof value.nickname === "string" && validColor(value.color);
}

export function isPreference(value: unknown): value is Preference {
  return isObject(value) && isId(value.targetGuestId) && typeof value.muted === "boolean" && typeof value.blocked === "boolean";
}

export function isRoom(value: unknown): value is Room {
  return value === "public:lobby" || value === "public:sketch";
}

export function validResponse(operation: keyof Backend, result: unknown): boolean {
  switch (operation) {
    case "erase": return isObject(result) && (result.guestId === null || isId(result.guestId));
    case "discover": return isObject(result) && Number.isInteger(result.rulesVersion) &&
      Array.isArray(result.rooms) && result.rooms.length <= 2 && result.rooms.every((entry) =>
        isObject(entry) && isRoom(entry.id) && typeof entry.name === "string");
    case "preferences": return Array.isArray(result) && result.length <= 100 && result.every(isPreference);
    case "preference":
    case "report":
    case "appeal":
    case "ack-alert": return result === null;
    case "alerts": return result === null || isObject(result) &&
      (result.kind === "child_safety" || result.kind === "digest") && Array.isArray(result.ids) &&
      result.ids.length > 0 && result.ids.length <= 100 && result.ids.every(isId) &&
      typeof result.count === "number" && Number.isSafeInteger(result.count) && result.count > 0;
    case "visibility": return Number.isSafeInteger(result);
    case "enroll": return isObject(result) && isId(result.guestId);
    case "join": return isMember(result);
    case "leave":
    case "heartbeat": return result === null;
    case "drawing":
      return isObject(result) && isId(result.drawingId) && isMember(result.author) && Number.isFinite(result.expiresAt) &&
        typeof result.duplicate === "boolean" && Array.isArray(result.audience) && result.audience.length <= 16 &&
        result.audience.every(isId) && (result.evictedId === undefined || isId(result.evictedId));
    case "replay":
      return Array.isArray(result) && result.length <= 64 && result.every((entry) =>
        isObject(entry) && isId(entry.drawingId) && isMember(entry.author) && Number.isFinite(entry.expiresAt) &&
        isObject(entry.drawing) && Number.isInteger(entry.drawing.w) && Number.isInteger(entry.drawing.h) &&
        typeof entry.drawing.data === "string" && entry.drawing.data.length <= 8192 &&
        (entry.drawing.text === undefined || typeof entry.drawing.text === "string" && entry.drawing.text.length <= 160));
  }
}

export function parseHello(input: string): Hello | null {
  if (input.length > 4096) return null;
  let frame: Record<string, unknown>;
  try {
    frame = JSON.parse(input);
  } catch {
    return null;
  }
  if (!frame || frame.t !== "hello" || frame.v !== 1) return null;
  if (!isRoom(frame.room)) return null;
  const nickname = sanitizeNickname(frame.nickname);
  if (!nickname || !validColor(frame.color) || typeof frame.rulesVersion !== "number" ||
      !Number.isSafeInteger(frame.rulesVersion) || frame.rulesVersion < 1 || frame.rulesVersion > 1000) return null;
  if (frame.credential !== undefined && (typeof frame.credential !== "string" || !HEX_SECRET.test(frame.credential))) return null;
  if (frame.turnstileToken !== undefined && (typeof frame.turnstileToken !== "string" || frame.turnstileToken.length > 2048)) return null;
  return {
    room: frame.room, nickname, color: frame.color, rulesVersion: frame.rulesVersion, credential: frame.credential,
    ageConfirmed: frame.ageConfirmed === true, turnstileToken: frame.turnstileToken,
  };
}

export function parseSafetyFrame(input: string): SafetyFrame | null {
  if (input.length > 512) return null;
  try {
    const frame: unknown = JSON.parse(input);
    if (!isObject(frame) || typeof frame.id !== "string" || !/^[a-zA-Z0-9_-]{6,40}$/.test(frame.id)) return null;
    const { id } = frame;
    if (frame.t === "preference" && isPreference(frame)) {
      return { t: "preference", id, targetGuestId: frame.targetGuestId, muted: frame.muted, blocked: frame.blocked };
    }
    if (frame.t === "report" && isId(frame.targetGuestId) && isPublicReportReason(frame.reason) &&
        (frame.drawingId === undefined || isId(frame.drawingId))) {
      return { t: frame.t, id, targetGuestId: frame.targetGuestId, reason: frame.reason, drawingId: frame.drawingId };
    }
  } catch {
    return null;
  }
  return null;
}

export async function callPublicBackend<T extends keyof Backend>(site: URL, secret: string, operation: T, input: Backend[T]["args"]): Promise<Backend[T]["result"]> {
  try {
    const response = await fetch(new URL(`/public-relay/${operation}`, site), {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${secret}` },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(BACKEND_TIMEOUT),
      redirect: "manual",
    });
    const result = await response.json();
    if (!response.ok) {
      const code = isObject(result) ? result.error : undefined;
      throw new RelayError(typeof code === "string" && /^[a-z_]{1,40}$/.test(code) && code !== "unauthorized" ? code : "unavailable");
    }
    if (!validResponse(operation, result)) throw new RelayError("unavailable");
    return result as Backend[T]["result"];
  } catch (error) {
    if (error instanceof RelayError) throw error;
    throw new RelayError("unavailable");
  }
}
