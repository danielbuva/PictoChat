import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

export function suspensionForCase(ctx: QueryCtx, caseId: Id<"moderationCases">) {
  return ctx.db.query("moderationSuspensions")
    .withIndex("by_caseId", (q) => q.eq("caseId", caseId))
    .unique();
}

export function activeEnrollmentCooldown(ctx: QueryCtx, cohort: string, now: number) {
  return ctx.db.query("moderationSuspensions")
    .withIndex("by_cohort_reversedAt_cooldownReversedAt_cooldownUntil", (q) =>
      q.eq("cohort", cohort).eq("reversedAt", undefined).eq("cooldownReversedAt", undefined).gt("cooldownUntil", now))
    .first();
}

export async function latestActiveSuspension(ctx: QueryCtx, guestId: Id<"guests">, now: number) {
  const [suspension, legacyCase] = await Promise.all([
    ctx.db.query("moderationSuspensions")
      .withIndex("by_guestId_and_reversedAt_and_expiresAt", (q) =>
        q.eq("guestId", guestId).eq("reversedAt", undefined).gt("expiresAt", now))
      .order("desc").first(),
    ctx.db.query("moderationCases")
      .withIndex("by_targetGuestId_and_status_and_suspendedUntil", (q) =>
        q.eq("targetGuestId", guestId).eq("status", "suspended").gt("suspendedUntil", now))
      .order("desc").first(),
  ]);
  return Math.max(suspension?.expiresAt ?? 0, legacyCase?.suspendedUntil ?? 0);
}

export async function legacySuspension(ctx: QueryCtx, guest: Doc<"guests">, now: number) {
  const recorded = await latestActiveSuspension(ctx, guest._id, now);
  // Earlier deployments could expire a case before its sanction. Preserve any unmatched
  // effective deadline until it elapses, even when a newer tracked sanction is reversed.
  const cached = guest.suspendedUntil ?? 0;
  const legacy = Math.max(guest.legacySuspendedUntil ?? 0, cached > recorded ? cached : 0);
  return legacy > now ? legacy : undefined;
}

export async function retainLegacySuspension(ctx: MutationCtx, record: Doc<"moderationCases">, now: number) {
  if (record.status !== "suspended" || record.suspendedUntil === undefined || record.suspendedUntil <= now) return;
  if (await suspensionForCase(ctx, record._id)) return;
  await ctx.db.insert("moderationSuspensions", {
    caseId: record._id,
    guestId: record.targetGuestId,
    issuedAt: record.reviewedAt ?? record.updatedAt,
    expiresAt: record.suspendedUntil,
  });
}

export function activeNetworkBan(ctx: QueryCtx, cohort: string, now: number) {
  return ctx.db.query("moderationSuspensions")
    .withIndex("by_cohort_ban_reversedAt_expiresAt", (q) =>
      q.eq("cohort", cohort).eq("networkBan", true).eq("reversedAt", undefined).gt("expiresAt", now))
    .first();
}
