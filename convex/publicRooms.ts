import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { findMember, findPreference, requireGuest, requireMember } from "./model/guests";
import { limits } from "./model/limits";
import {
  CASE_RETENTION,
  PREFERENCE_LIMIT,
  REPORTS_PER_CASE,
  REPORT_THRESHOLD,
  REPORT_WINDOW,
  RULES_VERSION,
  fail,
  invalidateVisibility,
  publicEnabled,
  reason,
  requirePublicEnabled,
  room,
  rooms,
} from "./model/policy";
import { openCase } from "./model/visibility";

const preference = {
  targetGuestId: v.id("guests"),
  muted: v.boolean(),
  blocked: v.boolean(),
};

export const discover = query({
  args: {},
  returns: v.object({ rulesVersion: v.number(), rooms: v.array(v.object({ id: room, name: v.string() })) }),
  handler: async (ctx) => ({
    rulesVersion: RULES_VERSION,
    rooms: (await publicEnabled(ctx)) ? [...rooms] : [],
  }),
});

export const preferences = query({
  args: { credential: v.string() },
  returns: v.array(v.object(preference)),
  handler: async (ctx, args) => {
    const guest = await requireGuest(ctx, args.credential);
    const entries = await ctx.db.query("preferences")
      .withIndex("by_guestId_and_targetGuestId", (q) => q.eq("guestId", guest._id))
      .take(PREFERENCE_LIMIT);
    const targets = await Promise.all(entries.map(({ targetGuestId }) => ctx.db.get("guests", targetGuestId)));
    return entries.flatMap(({ targetGuestId, muted, blocked }, index) =>
      targets[index] && !targets[index]?.deleted ? [{ targetGuestId, muted, blocked }] : []);
  },
});

export const setPreference = mutation({
  args: { credential: v.string(), ...preference },
  returns: v.null(),
  handler: async (ctx, { credential, targetGuestId, muted, blocked }) => {
    const guest = await requireGuest(ctx, credential);
    const now = Date.now();
    if (guest.expiresAt <= now) fail("invalid_credential");
    if (targetGuestId === guest._id) fail("invalid_target");
    if (muted || blocked) {
      const target = await ctx.db.get("guests", targetGuestId);
      if (!target || target.deleted) fail("invalid_target");
    }

    const previous = await findPreference(ctx, guest._id, targetGuestId);
    if (previous?.muted === muted && previous.blocked === blocked) return null;
    if (!previous && !muted && !blocked) return null;
    await limits.limit(ctx, "preference", { key: guest._id, throws: true });

    if (!muted && !blocked) {
      if (previous) await ctx.db.delete("preferences", previous._id);
    } else if (previous) {
      await ctx.db.patch("preferences", previous._id, { muted, blocked });
    } else {
      const existing = await ctx.db.query("preferences")
        .withIndex("by_guestId_and_targetGuestId", (q) => q.eq("guestId", guest._id))
        .take(PREFERENCE_LIMIT);
      if (existing.length >= PREFERENCE_LIMIT) fail("preference_limit");
      await ctx.db.insert("preferences", { guestId: guest._id, targetGuestId, muted, blocked });
    }
    await invalidateVisibility(ctx);
    return null;
  },
});

export const report = mutation({
  args: {
    credential: v.string(),
    lease: v.string(),
    targetGuestId: v.id("guests"),
    drawingId: v.optional(v.id("drawings")),
    reason,
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requirePublicEnabled(ctx);
    const now = Date.now();
    const reporter = await requireMember(ctx, args.credential, args.lease, now);
    if (reporter.guestId === args.targetGuestId) fail("invalid_target");

    const activeCase = await openCase(ctx, reporter.room, args.targetGuestId);
    if (activeCase) {
      const duplicate = await ctx.db.query("reports")
        .withIndex("by_caseId_and_reporterId", (q) =>
          q.eq("caseId", activeCase._id).eq("reporterId", reporter.guestId))
        .unique();
      if (duplicate) return null;
    }

    const drawing = args.drawingId ? await ctx.db.get("drawings", args.drawingId) : null;
    const target = args.drawingId ? null : await findMember(ctx, args.targetGuestId);
    if (args.drawingId) {
      if (!drawing || drawing.expiresAt <= now || drawing.room !== reporter.room ||
        drawing.authorId !== args.targetGuestId || !drawing.audience.includes(reporter.guestId)) {
        fail("invalid_target");
      }
    } else if (!target || target.expiresAt <= now || target.room !== reporter.room) {
      fail("invalid_target");
    }
    const evidence = drawing ?? target;
    if (!evidence) fail("invalid_target");

    if (activeCase && activeCase.reportCount >= REPORTS_PER_CASE) fail("case_full");
    await limits.limit(ctx, "report", { key: reporter.guestId, throws: true });
    await limits.limit(ctx, "overallReport", { throws: true });
    const caseId = activeCase?._id ?? await ctx.db.insert("moderationCases", {
      room: reporter.room,
      targetGuestId: args.targetGuestId,
      status: "open",
      held: false,
      reportCount: 0,
      updatedAt: now,
      expiresAt: now + CASE_RETENTION,
    });

    const recent = await ctx.db.query("reports")
      .withIndex("by_caseId", (q) => q.eq("caseId", caseId).gte("_creationTime", now - REPORT_WINDOW))
      .take(REPORTS_PER_CASE);
    // Indicate independence conservatively. A shared network counts as one source.
    const independentCohorts = new Set(recent.map((row) => row.cohort));
    independentCohorts.add(reporter.cohort);

    await ctx.db.insert("reports", {
      caseId,
      reporterId: reporter.guestId,
      cohort: reporter.cohort,
      reason: args.reason,
      nickname: evidence.nickname,
      color: evidence.color,
      drawing: drawing?.drawing,
      drawingId: drawing?._id,
    });
    const held = activeCase?.held === true || independentCohorts.size >= REPORT_THRESHOLD;
    await ctx.db.patch("moderationCases", caseId, {
      reportCount: (activeCase?.reportCount ?? 0) + 1,
      held,
      updatedAt: now,
    });
    if (held && !activeCase?.held) await invalidateVisibility(ctx);
    return null;
  },
});
