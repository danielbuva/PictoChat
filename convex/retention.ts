import { internal } from "./_generated/api";
import { internalMutation } from "./_generated/server";
import { findMember } from "./model/guests";
import { limits } from "./model/limits";
import { CASE_RETENTION, PREFERENCE_LIMIT, REPORTS_PER_CASE } from "./model/policy";
import { retainLegacySuspension } from "./model/suspensions";
import { v } from "convex/values";

const BATCH_SIZE = 8;
const PREFERENCE_BATCH = 32;

export const expire = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const now = Date.now();
    const [guests, members, drawings, cases, suspensions, removals, cohorts, alerts, audit] = await Promise.all([
      ctx.db.query("guests").withIndex("by_expiresAt", (q) => q.lte("expiresAt", now)).take(BATCH_SIZE),
      ctx.db.query("members").withIndex("by_expiresAt", (q) => q.lte("expiresAt", now)).take(BATCH_SIZE),
      ctx.db.query("drawings").withIndex("by_expiresAt", (q) => q.lte("expiresAt", now)).take(BATCH_SIZE),
      ctx.db.query("moderationCases").withIndex("by_expiresAt", (q) => q.gt("expiresAt", 0).lte("expiresAt", now)).take(BATCH_SIZE),
      ctx.db.query("moderationSuspensions").withIndex("by_expiresAt", (q) => q.lte("expiresAt", now)).take(BATCH_SIZE),
      ctx.db.query("drawingRemovals").withIndex("by_expiresAt", (q) => q.lte("expiresAt", now)).take(BATCH_SIZE),
      ctx.db.query("moderationSuspensions")
        .withIndex("by_cohortExpiresAt", (q) => q.gt("cohortExpiresAt", 0).lte("cohortExpiresAt", now)).take(BATCH_SIZE),
      ctx.db.query("moderationAlerts")
        .withIndex("by_sentAt", (q) => q.gt("sentAt", 0).lte("sentAt", now - CASE_RETENTION)).take(BATCH_SIZE),
      ctx.db.query("moderationAudit")
        .withIndex("by_expiresAt", (q) => q.gt("expiresAt", 0).lte("expiresAt", now)).take(BATCH_SIZE),
    ]);

    for (const member of members) await ctx.db.delete("members", member._id);
    for (const drawing of drawings) await ctx.db.delete("drawings", drawing._id);
    for (const suspension of suspensions) await ctx.db.delete("moderationSuspensions", suspension._id);
    const expiredSuspensions = new Set(suspensions.map(({ _id }) => _id));
    for (const cohort of cohorts) {
      if (!expiredSuspensions.has(cohort._id)) {
        await ctx.db.patch("moderationSuspensions", cohort._id, { cohort: undefined, cohortExpiresAt: undefined });
      }
    }
    for (const alert of alerts) await ctx.db.delete("moderationAlerts", alert._id);
    for (const entry of audit) await ctx.db.delete("moderationAudit", entry._id);
    for (const removal of removals) await ctx.db.delete("drawingRemovals", removal._id);
    for (const guest of guests) {
      const preferences = await ctx.db.query("preferences")
        .withIndex("by_guestId_and_targetGuestId", (q) => q.eq("guestId", guest._id))
        .take(PREFERENCE_LIMIT);
      for (const entry of preferences) await ctx.db.delete("preferences", entry._id);
      const member = await findMember(ctx, guest._id);
      if (member) await ctx.db.delete("members", member._id);
      await limits.reset(ctx, "join", { key: guest._id });
      await limits.reset(ctx, "hop", { key: guest._id });
      await limits.reset(ctx, "appeal", { key: guest._id });
      await limits.reset(ctx, "seriousReport", { key: guest._id });
      await limits.reset(ctx, "send", { key: guest._id });
      await limits.reset(ctx, "report", { key: guest._id });
      await limits.reset(ctx, "preference", { key: guest._id });
      await ctx.db.delete("guests", guest._id);
      await ctx.scheduler.runAfter(0, internal.retention.removeIncomingPreferences, { guestId: guest._id });
    }
    for (const record of cases) {
      await retainLegacySuspension(ctx, record, now);
      const reports = await ctx.db.query("reports")
        .withIndex("by_caseId", (q) => q.eq("caseId", record._id))
        .take(REPORTS_PER_CASE);
      for (const report of reports) await ctx.db.delete("reports", report._id);
      await ctx.db.delete("moderationCases", record._id);
    }
    if ([guests, members, drawings, cases, suspensions, removals, cohorts, alerts, audit].some((rows) => rows.length === BATCH_SIZE)) {
      await ctx.scheduler.runAfter(0, internal.retention.expire, {});
    }
    return null;
  },
});

export const removeIncomingPreferences = internalMutation({
  args: { guestId: v.id("guests") },
  returns: v.null(),
  handler: async (ctx, { guestId }) => {
    const rows = await ctx.db.query("preferences")
      .withIndex("by_targetGuestId", (q) => q.eq("targetGuestId", guestId))
      .take(PREFERENCE_BATCH);
    for (const row of rows) await ctx.db.delete("preferences", row._id);
    if (rows.length === PREFERENCE_BATCH) {
      await ctx.scheduler.runAfter(0, internal.retention.removeIncomingPreferences, { guestId });
    }
    return null;
  },
});
