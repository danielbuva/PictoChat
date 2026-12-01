import {
  COMPOSE_H,
  COMPOSE_LINE_H,
  COMPOSE_W,
  FAVORITE_COLORS,
  MAX_ENCODED_BYTES,
  NICKNAME_MAX,
  ROOM_COUNT,
} from "./constants";
import { decodeBitmap } from "./bitmap";

export const PROTOCOL_VERSION = 1;

export interface Member {
  id: string;
  nickname: string;
  /** Index into FAVORITE_COLORS. */
  color: number;
}

export interface ChatMessage {
  /** Server-assigned, strictly increasing per room. */
  seq: number;
  room: number;
  /** Client-generated id; used for de-duplication of retries. */
  id: string;
  from: Member;
  w: number;
  h: number;
  /** base64(RLE(ink indices)) */
  data: string;
  ts: number;
}

// ---- client -> server ----------------------------------------------------
export type ClientMsg =
  | {
      t: "hello";
      v: number;
      session: string;
      nickname: string;
      color: number;
      /** Opaque token from a previous `welcome`, to reclaim a seat. */
      resume?: string;
    }
  | { t: "join"; room: number; /** last seq seen, for replay on resume */ since?: number }
  | { t: "leave" }
  | { t: "send"; id: string; w: number; h: number; data: string }
  | { t: "profile"; nickname: string; color: number }
  | { t: "ping"; n: number };

// ---- server -> client ----------------------------------------------------
export type ServerMsg =
  | { t: "welcome"; you: Member; resume: string; counts: number[]; room: number | null }
  | { t: "counts"; counts: number[] }
  | { t: "joined"; room: number; members: Member[]; seq: number }
  | { t: "full"; room: number }
  | { t: "left"; room: number }
  | { t: "member_join"; room: number; member: Member }
  | { t: "member_leave"; room: number; member: Member }
  | { t: "member_update"; room: number; member: Member }
  | { t: "message"; msg: ChatMessage }
  | { t: "ack"; id: string; seq: number }
  | { t: "error"; code: ErrorCode; message: string; id?: string }
  | { t: "pong"; n: number };

export type ErrorCode =
  | "bad_request"
  | "not_in_room"
  | "rate_limited"
  | "too_large"
  | "version"
  | "full";

// ---- validation ------------------------------------------------------------

const SESSION_RE = /^[A-Za-z0-9_-]{3,32}$/;
const ID_RE = /^[A-Za-z0-9_-]{6,40}$/;

export function sanitizeNickname(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  // Strip control characters, collapse whitespace.
  const s = raw.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e]/g, "").trim();
  const chars = Array.from(s);
  if (chars.length === 0 || chars.length > NICKNAME_MAX) return null;
  return chars.join("");
}

export function validColor(c: unknown): c is number {
  return Number.isInteger(c) && (c as number) >= 0 && (c as number) < FAVORITE_COLORS.length;
}

export function validRoom(r: unknown): r is number {
  return Number.isInteger(r) && (r as number) >= 0 && (r as number) < ROOM_COUNT;
}

/** Parse and validate an untrusted client frame. Returns null if invalid. */
export function parseClientMsg(raw: string): ClientMsg | null {
  let m: any;
  try {
    m = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!m || typeof m !== "object" || typeof m.t !== "string") return null;
  switch (m.t) {
    case "hello": {
      const nickname = sanitizeNickname(m.nickname);
      if (m.v !== PROTOCOL_VERSION || typeof m.session !== "string" || !SESSION_RE.test(m.session))
        return null;
      if (!nickname || !validColor(m.color)) return null;
      if (m.resume !== undefined && (typeof m.resume !== "string" || m.resume.length > 64)) return null;
      return { t: "hello", v: m.v, session: m.session, nickname, color: m.color, resume: m.resume };
    }
    case "join":
      if (!validRoom(m.room)) return null;
      if (m.since !== undefined && !(Number.isInteger(m.since) && m.since >= 0)) return null;
      return { t: "join", room: m.room, since: m.since };
    case "leave":
      return { t: "leave" };
    case "profile": {
      const nickname = sanitizeNickname(m.nickname);
      if (!nickname || !validColor(m.color)) return null;
      return { t: "profile", nickname, color: m.color };
    }
    case "ping":
      return Number.isInteger(m.n) ? { t: "ping", n: m.n } : null;
    case "send": {
      if (typeof m.id !== "string" || !ID_RE.test(m.id)) return null;
      if (m.w !== COMPOSE_W) return null;
      if (!Number.isInteger(m.h) || m.h < COMPOSE_LINE_H || m.h > COMPOSE_H || m.h % COMPOSE_LINE_H)
        return null;
      if (typeof m.data !== "string" || m.data.length > Math.ceil(MAX_ENCODED_BYTES / 3) * 4) return null;
      // Full structural decode guarantees every client can render it identically.
      if (!decodeBitmap(m.data, m.w, m.h)) return null;
      return { t: "send", id: m.id, w: m.w, h: m.h, data: m.data };
    }
    default:
      return null;
  }
}
