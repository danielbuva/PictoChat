import type { Infer } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { findMember } from "./guests";
import { BAN_DURATION, DAY, HOUR, REPORT_THRESHOLD, REPORT_WINDOW, STRIKE_DECAY, penaltyLevel, reason } from "./policy";
import { legacySuspension } from "./suspensions";

type Vote = { cohort: string; cohortKnown?: boolean; weight?: number };

export function hasIndependentConsensus(reports: readonly Vote[]) {
  const strongestByCohort = new Map<string, number>();
  for (const report of reports) {
    if (!report.cohortKnown) continue;
    strongestByCohort.set(report.cohort, Math.max(strongestByCohort.get(report.cohort) ?? 0, report.weight ?? 1));
  }
  return strongestByCohort.size >= REPORT_THRESHOLD &&
    [...strongestByCohort.values()].reduce((sum, weight) => sum + weight, 0) >= REPORT_THRESHOLD;
}

export function reporterWeight(rating = 1) {
  return Math.min(1.5, Math.max(0.25, rating));
}

export function decayedStrikes(guest: Pick<Doc<"guests">, "strikes" | "lastStrikeAt">, now: number) {
  return Math.max(0, (guest.strikes ?? 0) - Math.floor(Math.max(0, now - (guest.lastStrikeAt ?? 0)) / STRIKE_DECAY));
}

export function penaltyForStrike(strike: number): { level: Infer<typeof penaltyLevel>; duration: number } {
  if (strike <= 1) return { level: "hide", duration: REPORT_WINDOW };
  if (strike === 2) return { level: "mute", duration: HOUR };
  if (strike === 3) return { level: "mute", duration: DAY };
  return { level: "ban", duration: BAN_DURATION };
}

export function isSerious(reasonCode: Infer<typeof reason>) {
  return reasonCode === "child_safety" || reasonCode === "threats" || reasonCode === "illegal_content";
}

export function seriousHold(ctx: QueryCtx, guestId: Id<"guests">) {
  return ctx.db.query("moderationCases").withIndex("by_target_severe_status", (q) =>
    q.eq("targetGuestId", guestId).eq("severe", true).eq("status", "open")).first();
}

export function activePenalty(ctx: QueryCtx, guestId: Id<"guests">, now: number) {
  return ctx.db.query("moderationCases").withIndex("by_target_penaltyUntil", (q) =>
    q.eq("targetGuestId", guestId).gt("penaltyUntil", now)).order("desc").first();
}

export async function applyDeviceSuspension(
  ctx: MutationCtx, caseId: Id<"moderationCases">, guest: Doc<"guests">, now: number, expiresAt: number, networkBan: boolean,
) {
  const member = await findMember(ctx, guest._id);
  const cohort = member?.cohortKnown === true && member.expiresAt > now ? member.cohort : undefined;
  const legacySuspendedUntil = await legacySuspension(ctx, guest, now);
  await ctx.db.insert("moderationSuspensions", {
    caseId, guestId: guest._id, issuedAt: now, expiresAt, cohort, cohortExpiresAt: cohort ? expiresAt : undefined,
    networkBan: cohort && networkBan ? true : undefined,
  });
  await ctx.db.patch("guests", guest._id, {
    suspendedUntil: Math.max(guest.suspendedUntil ?? 0, expiresAt), legacySuspendedUntil,
  });
  if (member) await ctx.db.delete("members", member._id);
}
