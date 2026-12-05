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
export const PROFILE_MESSAGE_MAX = 26;
export const DRAWING_DESCRIPTION_MAX = 256;
export const PRIVATE_PREFERENCE_LIMIT = 64;
export const PRIVATE_CREDENTIAL = /^[a-f0-9]{64}$/;
export const PRIVATE_PEER = /^[A-Za-z0-9_-]{22}$/;
export interface PrivateBlocks {
  blocked: string[];
  revision: number;
}

export interface Member {
  id: string;
  /** Safety identity scoped to this invitation, independent of the room seat. */
  peer?: string;
  nickname: string;
  /** Index into FAVORITE_COLORS. */
  color: number;
  message?: string;
}

export interface ChatMessage {
  /** Server-assigned, strictly increasing per room. */
  seq: number;
  room: number;
  /** Client-generated id; used for de-duplication of retries. */
  id: string;
  from: Omit<Member, "message">;
  w: number;
  h: number;
  /** base64(RLE(ink indices)) */
  data: string;
  description?: string;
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
      message?: string;
      /** Opaque token from a previous `welcome`, to reclaim a seat. */
      resume?: string;
      privateSafety?: PrivateBlocks & { credential: string };
    }
  | { t: "join"; room: number; /** last seq seen, for replay on resume */ since?: number; birthday?: boolean }
  | { t: "leave" }
  | { t: "send"; id: string; w: number; h: number; data: string; description?: string }
  | { t: "profile"; nickname: string; color: number; message?: string }
  | { t: "ping"; n: number }
  | { t: "private_block"; peer: string; blocked: boolean }
  /** Flag a member (optionally a specific message) for moderator review. */
  | { t: "report"; member: string; seq?: number };

// ---- server -> client ----------------------------------------------------
export type ServerMsg =
  | { t: "welcome"; you: Member; resume: string; counts: number[]; room: number | null; privateBlocks?: PrivateBlocks; keepalive?: "fixed" }
  | { t: "counts"; counts: number[] }
  | { t: "joined"; room: number; members: Member[]; seq: number; birthday?: boolean }
  | { t: "full"; room: number }
  | { t: "left"; room: number }
  | { t: "member_join"; room: number; member: Member; birthday?: boolean }
  | { t: "member_leave"; room: number; member: Member }
  | { t: "member_update"; room: number; member: Member }
  | { t: "message"; msg: ChatMessage }
  | ({ t: "private_blocks" } & PrivateBlocks)
  | { t: "ack"; id: string; seq: number }
  | { t: "error"; code: ErrorCode; message: string; id?: string }
  | { t: "pong"; n: number }
  | { t: "reported"; member: string };

export type ErrorCode =
  | "bad_request"
  | "not_in_room"
  | "rate_limited"
  | "too_large"
  | "version"
  | "full"
  /** Server or session capacity reached; the socket is closed, retry later. */
  | "busy";

// ---- validation ------------------------------------------------------------

const SESSION_RE = /^[A-Za-z0-9_-]{3,32}$/;
export const validSessionCode = (code: unknown): code is string => typeof code === "string" && SESSION_RE.test(code);
const ID_RE = /^[A-Za-z0-9_-]{6,40}$/;
const TOKEN_RE = /^[A-Za-z0-9_-]{8,64}$/;
/** Upper bound for a raw client frame before we even try JSON.parse. */
const MAX_RAW_FRAME = Math.ceil(MAX_ENCODED_BYTES / 3) * 4 + 512 + DRAWING_DESCRIPTION_MAX * 6;

/**
 * Invisible / layout-affecting code points we never allow in names:
 * C0/C1 controls, all "format" characters (zero-width space/joiners, bidi
 * overrides and isolates, BOM, soft hyphen, tag characters...), line/paragraph
 * separators, private-use and lone surrogates.
 */
const INVISIBLE_RE = /[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Zl}\p{Zp}\u034f\u115f\u1160\u3164\uffa0]/gu;
/** Combining marks: allow at most two stacked on one base ("Zalgo" guard). */
const ZALGO_RE = /(\p{M}{2})\p{M}+/gu;

function sanitizeProfileText(raw: unknown, max: number): string | null {
  if (typeof raw !== "string" || raw.length > max * 8) return null;
  const s = raw
    .normalize("NFC")
    .replace(/[\t\n\v\f\r\p{Zs}]/gu, " ")
    .replace(INVISIBLE_RE, "")
    .replace(ZALGO_RE, "$1")
    .replace(/ {2,}/g, " ")
    .trim();
  if (Array.from(s).length > max || /^\p{M}+$/u.test(s)) return null;
  return s;
}

export function sanitizeNickname(raw: unknown): string | null {
  return sanitizeProfileText(raw, NICKNAME_MAX) || null;
}

export function sanitizeProfileMessage(raw: unknown): string | null {
  return sanitizeProfileText(raw, PROFILE_MESSAGE_MAX);
}

export function sanitizeDrawingDescription(raw: unknown): string | null {
  return sanitizeProfileText(raw, DRAWING_DESCRIPTION_MAX);
}

const safeInt = (n: unknown, min = 0): n is number => Number.isSafeInteger(n) && (n as number) >= min;

export function validColor(c: unknown): c is number {
  return Number.isInteger(c) && (c as number) >= 0 && (c as number) < FAVORITE_COLORS.length;
}

export function validRoom(r: unknown): r is number {
  return Number.isInteger(r) && (r as number) >= 0 && (r as number) < ROOM_COUNT;
}

/** Parse and validate an untrusted client frame. Returns null if invalid. */
export function parseClientMsg(raw: string): ClientMsg | null {
  if (typeof raw !== "string" || raw.length > MAX_RAW_FRAME) return null;
  let m: any;
  try {
    m = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!m || typeof m !== "object" || Array.isArray(m) || typeof m.t !== "string") return null;
  // Output objects are always rebuilt from whitelisted fields, so extra keys
  // (including "__proto__"/"constructor") never propagate past this point.
  switch (m.t) {
    case "hello": {
      const nickname = sanitizeNickname(m.nickname);
      const message = m.message === undefined ? undefined : sanitizeProfileMessage(m.message);
      if (m.v !== PROTOCOL_VERSION || !validSessionCode(m.session))
        return null;
      if (!nickname || !validColor(m.color) || message === null) return null;
      if (m.resume !== undefined && (typeof m.resume !== "string" || !TOKEN_RE.test(m.resume))) return null;
      let privateSafety: Extract<ClientMsg, { t: "hello" }>["privateSafety"];
      if (m.privateSafety !== undefined) {
        const s = m.privateSafety;
        if (!s || typeof s.credential !== "string" || !PRIVATE_CREDENTIAL.test(s.credential) ||
            (s.revision !== undefined && !safeInt(s.revision)) ||
            !Array.isArray(s.blocked) || s.blocked.length > PRIVATE_PREFERENCE_LIMIT ||
            !s.blocked.every((peer: unknown) => typeof peer === "string" && PRIVATE_PEER.test(peer))) return null;
        privateSafety = { credential: s.credential, blocked: [...new Set<string>(s.blocked)], revision: s.revision ?? 0 };
      }
      return { t: "hello", v: m.v, session: m.session, nickname, color: m.color, resume: m.resume, message, privateSafety };
    }
    case "join":
      if (!validRoom(m.room)) return null;
      if (m.since !== undefined && !safeInt(m.since)) return null;
      if (m.birthday !== undefined && typeof m.birthday !== "boolean") return null;
      return { t: "join", room: m.room, since: m.since, birthday: m.birthday };
    case "leave":
      return { t: "leave" };
    case "profile": {
      const nickname = sanitizeNickname(m.nickname);
      const message = m.message === undefined ? undefined : sanitizeProfileMessage(m.message);
      if (!nickname || !validColor(m.color) || message === null) return null;
      return { t: "profile", nickname, color: m.color, message };
    }
    case "ping":
      return safeInt(m.n) ? { t: "ping", n: m.n } : null;
    case "report":
      if (typeof m.member !== "string" || !ID_RE.test(m.member)) return null;
      if (m.seq !== undefined && !safeInt(m.seq, 1)) return null;
      return { t: "report", member: m.member, seq: m.seq };
    case "private_block":
      return typeof m.peer === "string" && PRIVATE_PEER.test(m.peer) && typeof m.blocked === "boolean"
        ? { t: "private_block", peer: m.peer, blocked: m.blocked } : null;
    case "send": {
      if (typeof m.id !== "string" || !ID_RE.test(m.id)) return null;
      if (m.w !== COMPOSE_W) return null;
      if (!Number.isInteger(m.h) || m.h < COMPOSE_LINE_H || m.h > COMPOSE_H || m.h % COMPOSE_LINE_H)
        return null;
      if (typeof m.data !== "string" || m.data.length > Math.ceil(MAX_ENCODED_BYTES / 3) * 4) return null;
      // Full structural decode guarantees every client can render it identically.
      if (!decodeBitmap(m.data, m.w, m.h)) return null;
      const description = m.description === undefined ? undefined : sanitizeDrawingDescription(m.description);
      if (description === null) return null;
      return { t: "send", id: m.id, w: m.w, h: m.h, data: m.data, ...(description ? { description } : {}) };
    }
    default:
      return null;
  }
}
