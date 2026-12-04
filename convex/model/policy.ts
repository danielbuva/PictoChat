import { ConvexError, v, type Infer } from "convex/values";
import type { MutationCtx, QueryCtx } from "../_generated/server";

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

export const RULES_VERSION = 2;
export const ROOM_CAPACITY = 16;
export const DRAWINGS_PER_ROOM = 64;
export const MAX_DRAWING_CHARS = 8192;
export const PREFERENCE_LIMIT = 100;
export const LEASE_DURATION = 2 * MINUTE;
export const ENROLLMENT_COOLDOWN = 15 * MINUTE;
export const GUEST_RETENTION = 90 * DAY;
export const DRAWING_RETENTION = 5 * MINUTE;
export const CASE_RETENTION = 30 * DAY;
export const REPORT_WINDOW = 15 * MINUTE;
export const REPORT_THRESHOLD = 3;
export const REPORTS_PER_CASE = 16;
export const FRESH_DEVICE_COOLDOWN = 30_000;
export const STRIKE_DECAY = 7 * DAY;
export const BAN_DURATION = 7 * DAY;
export const APPEAL_MAX_LENGTH = 500;

export const room = v.union(v.literal("public:lobby"), v.literal("public:sketch"));
export const rooms: ReadonlyArray<{ id: Infer<typeof room>; name: string }> = [
  { id: "public:lobby", name: "Lobby" },
  { id: "public:sketch", name: "Sketch room" },
];

export const drawing = v.object({ w: v.number(), h: v.number(), data: v.string(), text: v.optional(v.string()) });
export const reason = v.union(
  v.literal("harassment"),
  v.literal("unsafe_content"),
  v.literal("personal_information"),
  v.literal("spam"),
  v.literal("other"),
  v.literal("inappropriate_name"),
  v.literal("child_safety"),
  v.literal("threats"),
  v.literal("illegal_content"),
);
export const caseStatus = v.union(v.literal("open"), v.literal("restored"), v.literal("suspended"), v.literal("reversed"), v.literal("upheld"), v.literal("preserved"), v.literal("expired"));
export const casePriority = v.union(v.literal("immediate"), v.literal("digest"), v.literal("low"));
export const penaltyLevel = v.union(v.literal("hide"), v.literal("mute"), v.literal("ban"));
export const alertKind = v.union(v.literal("child_safety"), v.literal("digest"));
export const auditAction = v.union(
  v.literal("read_evidence"), v.literal("restore"), v.literal("uphold"), v.literal("ban"),
  v.literal("preserve_and_report"), v.literal("suspend"), v.literal("reverse_suspension"),
);
export const reversalReason = v.union(v.literal("appeal_accepted"), v.literal("review_corrected"), v.literal("other"));

export function fail(code: string): never {
  throw new ConvexError({ code });
}

export async function publicConfig(ctx: QueryCtx) {
  return ctx.db.query("publicConfig").withIndex("by_key", (q) => q.eq("key", "public")).unique();
}

export function restoreMode() {
  return process.env.DUALSCREEN_RESTORE_MODE === "true";
}

export function requirePublicDataAvailable() {
  if (restoreMode()) fail("disabled");
}

export async function publicEnabled(ctx: QueryCtx) {
  if (restoreMode() || process.env.DUALSCREEN_PUBLIC_ROOMS !== "true") return false;
  return (await publicConfig(ctx))?.enabled === true;
}

export async function requirePublicEnabled(ctx: QueryCtx) {
  if (!(await publicEnabled(ctx))) fail("disabled");
}

export async function invalidateVisibility(ctx: MutationCtx) {
  const config = await publicConfig(ctx);
  if (config) await ctx.db.patch("publicConfig", config._id, { revision: (config.revision ?? 0) + 1 });
}

export function leaseIsValid(value: string) {
  return value.length === 36 && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
}

export function digestIsValid(value: string) {
  return value.length === 64 && /^[0-9a-f]{64}$/.test(value);
}
