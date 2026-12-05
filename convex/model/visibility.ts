import type { Infer } from "convex/values";
import type { Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { findPreference } from "./guests";
import { room } from "./policy";

export function openCase(ctx: QueryCtx, roomId: Infer<typeof room>, targetGuestId: Id<"guests">) {
  return ctx.db.query("moderationCases")
    .withIndex("by_room_target_status_appeal_accepting", (q) =>
      q.eq("room", roomId).eq("targetGuestId", targetGuestId).eq("status", "open").eq("appealOf", undefined).eq("acceptingReports", undefined))
    .unique();
}

export async function canSeeDrawing(ctx: QueryCtx, viewerId: Id<"guests">, authorId: Id<"guests">) {
  if (viewerId === authorId) return true;
  const [viewerPreference, authorPreference] = await Promise.all([
    findPreference(ctx, viewerId, authorId),
    findPreference(ctx, authorId, viewerId),
  ]);
  return !viewerPreference?.muted && !viewerPreference?.blocked && !authorPreference?.blocked;
}

export function inLeaseAudience(
  drawing: { audienceLeases?: { guestId: Id<"guests">; lease: string }[] },
  member: { guestId: Id<"guests">; lease: string },
) {
  return drawing.audienceLeases?.some(({ guestId, lease }) => guestId === member.guestId && lease === member.lease) ?? false;
}
