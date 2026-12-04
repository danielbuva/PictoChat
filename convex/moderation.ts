import { paginationResultValidator } from "convex/server";
import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";
import { findMember } from "./model/guests";
import { DAY, ENROLLMENT_COOLDOWN, REPORTS_PER_CASE, caseStatus, drawing, fail, invalidateVisibility, publicConfig, reason, restoreMode, reversalReason, room } from "./model/policy";
import { latestActiveSuspension, legacySuspension, suspensionForCase } from "./model/suspensions";

const caseRecord = v.object({
  caseId: v.id("moderationCases"),
  room,
  targetGuestId: v.id("guests"),
  status: caseStatus,
  held: v.boolean(),
  reportCount: v.number(),
  updatedAt: v.number(),
  reviewedAt: v.optional(v.number()),
  suspendedUntil: v.optional(v.number()),
  reversedAt: v.optional(v.number()),
  reversalReason: v.optional(reversalReason),
});

const pagination = v.object({ numItems: v.number(), cursor: v.union(v.string(), v.null()) });

function validatePageSize(numItems: number) {
  if (!Number.isSafeInteger(numItems) || numItems < 1 || numItems > 50) fail("bad_request");
}

export const setEnabled = internalMutation({
  args: { enabled: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { enabled }) => {
    if (enabled && (restoreMode() || process.env.PICTOCHAT_PUBLIC_ROOMS !== "true")) fail("disabled");
    const setting = await publicConfig(ctx);
    if (setting) await ctx.db.patch("publicConfig", setting._id, { enabled, revision: (setting.revision ?? 0) + 1 });
    else await ctx.db.insert("publicConfig", { key: "public", enabled, revision: 0 });
    return null;
  },
});

export const queue = internalQuery({
  args: { status: caseStatus, paginationOpts: pagination },
  returns: paginationResultValidator(caseRecord),
  handler: async (ctx, { status, paginationOpts }) => {
    validatePageSize(paginationOpts.numItems);
    const result = await ctx.db.query("moderationCases")
      .withIndex("by_status_and_updatedAt", (q) => q.eq("status", status))
      .order("desc")
      .paginate(paginationOpts);
    return {
      ...result,
      page: result.page.map(({ _id, room, targetGuestId, status, held, reportCount, updatedAt, reviewedAt, suspendedUntil, reversedAt, reversalReason }) =>
        ({ caseId: _id, room, targetGuestId, status, held, reportCount, updatedAt, reviewedAt, suspendedUntil, reversedAt, reversalReason })),
    };
  },
});

export const evidence = internalQuery({
  args: { caseId: v.id("moderationCases") },
  returns: v.array(v.object({
    reportedAt: v.number(),
    reason,
    nickname: v.optional(v.string()),
    color: v.optional(v.number()),
    drawing: v.optional(drawing),
    drawingId: v.optional(v.id("drawings")),
    drawingRemovedAt: v.optional(v.number()),
  })),
  handler: async (ctx, { caseId }) => {
    const record = await ctx.db.get("moderationCases", caseId);
    if (!record) return [];
    const guest = await ctx.db.get("guests", record.targetGuestId);
    const redact = !guest || guest.deleted;
    const reports = await ctx.db.query("reports")
      .withIndex("by_caseId", (q) => q.eq("caseId", caseId))
      .take(REPORTS_PER_CASE);
    return reports.map(({ _creationTime, reason, nickname, color, drawing, drawingId, drawingRemovedAt }) => ({
      reportedAt: _creationTime, reason, drawingRemovedAt, ...(!redact && { nickname, color, drawing, drawingId }),
    }));
  },
});

export const removeDrawing = internalMutation({
  args: { caseId: v.id("moderationCases"), drawingId: v.id("drawings") },
  returns: v.null(),
  handler: async (ctx, { caseId, drawingId }) => {
    const record = await ctx.db.get("moderationCases", caseId);
    if (!record) fail("missing_case");
    const reports = await ctx.db.query("reports").withIndex("by_caseId", (q) => q.eq("caseId", caseId)).take(REPORTS_PER_CASE);
    const matching = reports.filter((report) => report.drawingId === drawingId);
    if (!matching.length) fail("unreported_drawing");
    if (matching.some((report) => report.drawingRemovedAt !== undefined)) return null;
    const entry = await ctx.db.get("drawings", drawingId);
    const now = Date.now();
    if (!entry || entry.expiresAt <= now) fail("drawing_unavailable");
    if (entry.room !== record.room || entry.authorId !== record.targetGuestId) fail("unreported_drawing");

    const ring = await ctx.db.query("drawingRings").withIndex("by_room", (q) => q.eq("room", record.room)).unique();
    if (ring) await ctx.db.patch("drawingRings", ring._id, { drawingIds: ring.drawingIds.filter((id) => id !== drawingId) });
    await ctx.db.insert("drawingRemovals", {
      room: entry.room, authorId: entry.authorId, eventId: entry.eventId, expiresAt: entry.expiresAt,
    });
    await ctx.db.delete("drawings", drawingId);
    for (const report of matching) await ctx.db.patch("reports", report._id, { drawingRemovedAt: now });
    await invalidateVisibility(ctx);
    return null;
  },
});

export const review = internalMutation({
  args: { caseId: v.id("moderationCases"), decision: v.union(v.literal("restore"), v.literal("suspend")) },
  returns: v.null(),
  handler: async (ctx, { caseId, decision }) => {
    const record = await ctx.db.get("moderationCases", caseId);
    if (!record) fail("missing_case");
    const status = decision === "suspend" ? "suspended" : "restored";
    if (record.status === status) return null;
    if (record.status !== "open") fail("case_closed");

    const now = Date.now();
    let suspendedUntil: number | undefined;
    if (decision === "suspend") {
      const target = await ctx.db.get("guests", record.targetGuestId);
      if (!target || target.deleted) fail("invalid_target");
      const legacySuspendedUntil = await legacySuspension(ctx, target, now);
      const member = await findMember(ctx, target._id);
      const cohort = member?.cohortKnown === true && member.expiresAt > now ? member.cohort : undefined;
      suspendedUntil = now + DAY;
      await ctx.db.insert("moderationSuspensions", {
        caseId, guestId: target._id, issuedAt: now, expiresAt: suspendedUntil,
        cohort, cohortExpiresAt: cohort ? suspendedUntil : undefined,
      });
      await ctx.db.patch("guests", target._id, {
        suspendedUntil: Math.max(target.suspendedUntil ?? 0, suspendedUntil), legacySuspendedUntil,
      });
      if (member) await ctx.db.delete("members", member._id);
    }
    await ctx.db.patch("moderationCases", caseId, {
      held: false,
      status,
      reviewedAt: now,
      updatedAt: now,
      suspendedUntil,
    });
    await invalidateVisibility(ctx);
    return null;
  },
});

export const activeSuspensions = internalQuery({
  args: { after: v.number(), paginationOpts: pagination },
  returns: paginationResultValidator(v.object({
    caseId: v.id("moderationCases"), guestId: v.id("guests"), issuedAt: v.number(), expiresAt: v.number(),
  })),
  handler: async (ctx, { after, paginationOpts }) => {
    validatePageSize(paginationOpts.numItems);
    if (!Number.isSafeInteger(after) || after < 0) fail("bad_request");
    const result = await ctx.db.query("moderationSuspensions")
      .withIndex("by_reversedAt_and_expiresAt", (q) => q.eq("reversedAt", undefined).gt("expiresAt", after))
      .paginate(paginationOpts);
    return { ...result, page: result.page.map(({ caseId, guestId, issuedAt, expiresAt }) => ({ caseId, guestId, issuedAt, expiresAt })) };
  },
});

export const reverseSuspension = internalMutation({
  args: { caseId: v.id("moderationCases"), reason: reversalReason },
  returns: v.null(),
  handler: async (ctx, { caseId, reason }) => {
    const [record, suspension] = await Promise.all([
      ctx.db.get("moderationCases", caseId), suspensionForCase(ctx, caseId),
    ]);
    if (record?.reversedAt !== undefined || suspension?.reversedAt !== undefined) return null;
    if (!suspension && record?.status !== "suspended") fail("missing_suspension");

    const now = Date.now();
    const guestId = suspension?.guestId ?? record!.targetGuestId;
    const guest = await ctx.db.get("guests", guestId);
    const legacySuspendedUntil = guest ? await legacySuspension(ctx, guest, now) : undefined;
    if (record) await ctx.db.patch("moderationCases", caseId, {
      status: "reversed", updatedAt: now, reversedAt: now, reversalReason: reason,
    });
    if (suspension) await ctx.db.patch("moderationSuspensions", suspension._id, {
      reversedAt: now, reversalReason: reason, cohort: undefined, cohortExpiresAt: undefined,
    });
    if (guest) {
      const suspendedUntil = Math.max(await latestActiveSuspension(ctx, guestId, now), legacySuspendedUntil ?? 0) || undefined;
      if (guest.deleted && suspendedUntil === undefined) {
        await ctx.db.delete("guests", guestId);
      } else {
        await ctx.db.patch("guests", guestId, {
          suspendedUntil, legacySuspendedUntil, ...(guest.deleted && { expiresAt: suspendedUntil }),
        });
      }
    }
    await invalidateVisibility(ctx);
    return null;
  },
});

export const enrollmentCooldown = internalQuery({
  args: { caseId: v.id("moderationCases") },
  returns: v.union(v.null(), v.object({
    cohortAvailable: v.boolean(),
    suspensionExpiresAt: v.number(),
    suspensionReversedAt: v.optional(v.number()),
    startedAt: v.optional(v.number()),
    until: v.optional(v.number()),
    reversedAt: v.optional(v.number()),
    reversalReason: v.optional(reversalReason),
  })),
  handler: async (ctx, { caseId }) => {
    const record = await suspensionForCase(ctx, caseId);
    if (!record) return null;
    return {
      cohortAvailable: record.cohort !== undefined,
      suspensionExpiresAt: record.expiresAt,
      suspensionReversedAt: record.reversedAt,
      startedAt: record.cooldownStartedAt,
      until: record.cooldownUntil,
      reversedAt: record.cooldownReversedAt,
      reversalReason: record.cooldownReversalReason,
    };
  },
});

export const applyEnrollmentCooldown = internalMutation({
  args: { caseId: v.id("moderationCases") },
  returns: v.null(),
  handler: async (ctx, { caseId }) => {
    const record = await suspensionForCase(ctx, caseId);
    if (!record) fail("cooldown_unavailable");
    if (record.cooldownStartedAt !== undefined) return null;
    const now = Date.now();
    if (record.reversedAt !== undefined || record.expiresAt <= now) fail("suspension_inactive");
    if (record.cohort === undefined) fail("cooldown_unavailable");

    const cooldownUntil = Math.min(now + ENROLLMENT_COOLDOWN, record.expiresAt);
    await ctx.db.patch("moderationSuspensions", record._id, {
      cooldownStartedAt: now, cooldownUntil, cohortExpiresAt: cooldownUntil,
    });
    return null;
  },
});

export const reverseEnrollmentCooldown = internalMutation({
  args: { caseId: v.id("moderationCases"), reason: reversalReason },
  returns: v.null(),
  handler: async (ctx, { caseId, reason }) => {
    const record = await suspensionForCase(ctx, caseId);
    if (!record || record.cooldownStartedAt === undefined) fail("missing_cooldown");
    if (record.cooldownReversedAt !== undefined) return null;
    await ctx.db.patch("moderationSuspensions", record._id, {
      cooldownReversedAt: Date.now(), cooldownReversalReason: reason, cohort: undefined, cohortExpiresAt: undefined,
    });
    return null;
  },
});
