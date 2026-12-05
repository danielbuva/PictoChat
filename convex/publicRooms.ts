import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";
import { enqueueAlert } from "./model/alerts";
import { activePenalty, applyDeviceSuspension, decayedStrikes, hasIndependentConsensus, isSerious, penaltyForStrike, reporterWeight, seriousHold } from "./model/enforcement";
import { findMember, findPreference, requireGuest, requireMember } from "./model/guests";
import { limits } from "./model/limits";
import {
  APPEAL_MAX_LENGTH,
  CASE_RETENTION,
  PREFERENCE_LIMIT,
  REPORTS_PER_CASE,
  REPORT_WINDOW,
  RULES_VERSION,
  fail,
  invalidateVisibility,
  publicEnabled,
  reason,
  requirePublicEnabled,
  requirePublicDataAvailable,
  room,
  rooms,
} from "./model/policy";
import { inLeaseAudience, openCase } from "./model/visibility";

const preference = {
  targetGuestId: v.id("guests"),
  muted: v.boolean(),
  blocked: v.boolean(),
};

export const discover = internalQuery({
  args: {},
  returns: v.object({ rulesVersion: v.number(), rooms: v.array(v.object({ id: room, name: v.string() })) }),
  handler: async (ctx) => ({
    rulesVersion: RULES_VERSION,
    rooms: (await publicEnabled(ctx)) ? [...rooms] : [],
  }),
});

export const preferences = internalQuery({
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

export const setPreference = internalMutation({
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

export const report = internalMutation({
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

    const targetGuest = await ctx.db.get("guests", args.targetGuestId);
    if (!targetGuest || targetGuest.deleted) fail("invalid_target");

    const drawing = args.drawingId ? await ctx.db.get("drawings", args.drawingId) : null;
    const target = await findMember(ctx, args.targetGuestId);
    const targetPresent = target && target.expiresAt > now && target.room === reporter.room &&
      target.generation === reporter.generation;
    if (args.drawingId) {
      if (!drawing || drawing.expiresAt <= now || drawing.room !== reporter.room ||
        drawing.authorId !== args.targetGuestId || !inLeaseAudience(drawing, reporter)) fail("invalid_target");
    } else if (!targetPresent) {
      fail("invalid_target");
    }
    const evidence = drawing ?? target;
    if (!evidence) fail("invalid_target");

    // Rotate ordinary observation windows. Serious cases remain open until the owner decides.
    let activeCase = await openCase(ctx, reporter.room, args.targetGuestId);
    if (activeCase && !activeCase.severe && (
      !activeCase.penaltyLevel && activeCase.updatedAt <= now - REPORT_WINDOW ||
      activeCase.penaltyLevel && (activeCase.penaltyUntil ?? 0) <= now
    )) {
      await ctx.db.patch("moderationCases", activeCase._id, {
        acceptingReports: false, ...(!activeCase.priority && { status: "expired", held: false }),
      });
      activeCase = null;
    }
    const existingCaseId = activeCase?._id;
    const ownReports = existingCaseId ? await ctx.db.query("reports")
      .withIndex("by_caseId_and_reporterId", (q) =>
        q.eq("caseId", existingCaseId).eq("reporterId", reporter.guestId))
      .take(REPORTS_PER_CASE) : [];
    const serious = isSerious(args.reason);
    const isDuplicate = serious
      ? ownReports.some((row) => row.reason === args.reason && row.drawingId === args.drawingId)
      : ownReports.length > 0 && args.reason !== "inappropriate_name" || ownReports.some((row) => row.reason === args.reason);
    const upgradesNameReport = args.reason === "inappropriate_name" && !isDuplicate && ownReports.find((row) => !isSerious(row.reason));

    // A report hide belongs to this lease. There are no persistent report-generated blocks.
    if (!reporter.reported?.includes(targetGuest._id)) {
      await ctx.db.patch("members", reporter._id, {
        reported: [...(reporter.reported ?? []).slice(-31), targetGuest._id],
      });
      await invalidateVisibility(ctx);
    }
    if (isDuplicate) return null;

    // Reserve room for serious escalation when a case is flooded by ordinary reports.
    if (!upgradesNameReport && activeCase && activeCase.reportCount >= REPORTS_PER_CASE - (serious ? 0 : 2)) {
      if (!serious) return null;
      await ctx.db.patch("moderationCases", activeCase._id, { acceptingReports: false });
      activeCase = null;
    }
    await limits.limit(ctx, serious ? "seriousReport" : "report", { key: reporter.guestId, throws: true });
    await limits.limit(ctx, serious ? "overallSeriousReport" : "overallReport", { throws: true });

    const caseId = activeCase?._id ?? await ctx.db.insert("moderationCases", {
      room: reporter.room,
      targetGuestId: args.targetGuestId,
      status: "open",
      held: false,
      reportCount: 0,
      updatedAt: now,
      // Pending child-safety review does not expire automatically.
      expiresAt: args.reason === "child_safety" ? undefined : now + CASE_RETENTION,
    });
    const rating = (await ctx.db.get("guests", reporter.guestId))?.reporterRating;
    const vote = { cohort: reporter.cohort, cohortKnown: reporter.cohortKnown, weight: reporterWeight(rating) };
    const fields = {
      ...vote,
      reason: args.reason,
      nickname: evidence.nickname,
      color: evidence.color,
      drawing: drawing?.drawing,
      drawingId: drawing?._id,
    };
    if (upgradesNameReport) await ctx.db.patch("reports", upgradesNameReport._id, fields);
    else await ctx.db.insert("reports", { caseId, reporterId: reporter.guestId, ...fields });

    let penaltyLevel = activeCase?.penaltyLevel;
    let penaltyUntil = activeCase?.penaltyUntil;
    let priority = activeCase?.priority;
    const severe = serious || activeCase?.severe === true;
    if (!penaltyLevel && !severe) {
      const recent = await ctx.db.query("reports")
        .withIndex("by_caseId", (q) => q.eq("caseId", caseId).gte("_creationTime", now - REPORT_WINDOW))
        .take(REPORTS_PER_CASE);
      if (hasIndependentConsensus(recent)) {
        // An ordinary case may advance a strike only when the preceding penalty has elapsed.
        const existing = await activePenalty(ctx, targetGuest._id, now);
        if (!existing && !(await seriousHold(ctx, targetGuest._id))) {
          const strikes = Math.min(4, decayedStrikes(targetGuest, now) + 1);
          const penalty = penaltyForStrike(strikes);
          penaltyLevel = penalty.level;
          penaltyUntil = now + penalty.duration;
          if (strikes >= 2) priority = "digest";
          await ctx.db.patch("guests", targetGuest._id, { strikes, lastStrikeAt: now });
          if (penalty.level === "ban") await applyDeviceSuspension(ctx, caseId, targetGuest, now, penaltyUntil, true);
        }
      }
    }
    const childSafety = args.reason === "child_safety";
    if (childSafety) priority = "immediate";
    else if (serious && !priority) priority = "digest";
    if (priority && priority !== activeCase?.priority) await enqueueAlert(ctx, caseId, childSafety, now);

    const held = severe || penaltyLevel !== undefined || activeCase?.held === true;
    await ctx.db.patch("moderationCases", caseId, {
      reportCount: (activeCase?.reportCount ?? 0) + (upgradesNameReport ? 0 : 1),
      held, severe, priority, penaltyLevel, penaltyUntil, updatedAt: now,
      ...(childSafety ? { expiresAt: undefined } : {}),
    });
    if (args.reason === "inappropriate_name" && targetPresent) {
      await ctx.db.patch("guests", targetGuest._id, {
        renameFrom: target.nickname.normalize("NFKC").toLowerCase(), renameCaseId: caseId,
      });
      await ctx.db.delete("members", target._id);
    }
    if (held || args.reason === "inappropriate_name") await invalidateVisibility(ctx);
    return null;
  },
});

export const appeal = internalMutation({
  args: { credential: v.string(), requestId: v.string(), message: v.string() },
  returns: v.null(),
  handler: async (ctx, { credential, requestId, message }) => {
    requirePublicDataAvailable();
    const now = Date.now();
    const guest = await requireGuest(ctx, credential);
    if (guest.expiresAt <= now) fail("invalid_credential");
    const trimmed = message.trim();
    if (!/^[a-zA-Z0-9_-]{6,64}$/.test(requestId) || !trimmed || trimmed.length > APPEAL_MAX_LENGTH) fail("bad_request");
    const duplicate = await ctx.db.query("moderationCases")
      .withIndex("by_target_appealRequestId", (q) => q.eq("targetGuestId", guest._id).eq("appealRequestId", requestId)).unique();
    if (duplicate) return null;

    const enforced = await activePenalty(ctx, guest._id, now) ?? await seriousHold(ctx, guest._id) ??
      (await ctx.db.query("moderationCases").withIndex("by_targetGuestId", (q) => q.eq("targetGuestId", guest._id))
        .order("desc").take(16)).find((record) => !record.appealOf && (record.held || record.reviewedAt || guest.renameFrom));
    if (!enforced) fail("appeal_unavailable");
    const pending = await ctx.db.query("moderationCases")
      .withIndex("by_appealOf_and_status", (q) => q.eq("appealOf", enforced._id).eq("status", "open")).first();
    if (pending) return null;
    await limits.limit(ctx, "appeal", { key: guest._id, throws: true });
    await ctx.db.insert("moderationCases", {
      room: enforced.room, targetGuestId: guest._id, status: "open", priority: "low",
      held: false, reportCount: 0, updatedAt: now, expiresAt: now + CASE_RETENTION,
      appealOf: enforced._id, appealRequestId: requestId, appealMessage: trimmed,
    });
    return null;
  },
});
