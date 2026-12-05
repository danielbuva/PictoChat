import { paginationResultValidator } from "convex/server";
import { v, type Infer } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, internalQuery, type MutationCtx } from "./_generated/server";
import { applyDeviceSuspension, decayedStrikes, reporterWeight } from "./model/enforcement";
import { BAN_DURATION, CASE_RETENTION, DAY, ENROLLMENT_COOLDOWN, REPORTS_PER_CASE, auditAction, casePriority, caseStatus, drawing, fail, invalidateVisibility, publicConfig, reason, restoreMode, reversalReason, room } from "./model/policy";
import { latestActiveSuspension, legacySuspension, suspensionForCase } from "./model/suspensions";

const caseRecord = v.object({
  caseId: v.id("moderationCases"),
  room,
  targetGuestId: v.id("guests"),
  status: caseStatus,
  held: v.boolean(),
  priority: v.optional(casePriority),
  penaltyUntil: v.optional(v.number()),
  appealOf: v.optional(v.id("moderationCases")),
  appealMessage: v.optional(v.string()),
  preservedAt: v.optional(v.number()),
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
    if (enabled && (restoreMode() || process.env.DUALSCREEN_PUBLIC_ROOMS !== "true")) fail("disabled");
    const setting = await publicConfig(ctx);
    if (setting) {
      if (enabled === setting.enabled) return null;
      await ctx.db.patch("publicConfig", setting._id, {
        enabled, revision: (setting.revision ?? 0) + 1, generation: (setting.generation ?? 0) + 1,
      });
    } else await ctx.db.insert("publicConfig", { key: "public", enabled, revision: 0, generation: 0 });
    return null;
  },
});

export const queue = internalQuery({
  args: { status: caseStatus, priority: v.optional(casePriority), paginationOpts: pagination },
  returns: paginationResultValidator(caseRecord),
  handler: async (ctx, { status, priority, paginationOpts }) => {
    validatePageSize(paginationOpts.numItems);
    const cases = ctx.db.query("moderationCases");
    const indexed = priority
      ? cases.withIndex("by_status_priority_updatedAt", (q) => q.eq("status", status).eq("priority", priority))
      : cases.withIndex("by_status_and_updatedAt", (q) => q.eq("status", status));
    const result = await indexed.order("desc").paginate(paginationOpts);
    return {
      ...result,
      page: result.page.map(({
        _id, room, targetGuestId, status, held, reportCount, updatedAt, reviewedAt, suspendedUntil,
        reversedAt, reversalReason, priority, penaltyUntil, appealOf, appealMessage, preservedAt,
      }) => ({
        caseId: _id, room, targetGuestId, status, held, reportCount, updatedAt, reviewedAt, suspendedUntil,
        reversedAt, reversalReason, priority, penaltyUntil, appealOf, appealMessage, preservedAt,
      })),
    };
  },
});

export const evidence = internalMutation({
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
    const redact = (!guest || guest.deleted) && record.expiresAt !== undefined;
    await writeAudit(ctx, record, "read_evidence");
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

async function writeAudit(ctx: MutationCtx, record: Doc<"moderationCases">, action: Infer<typeof auditAction>) {
  await ctx.db.insert("moderationAudit", {
    caseId: record._id, action, at: Date.now(),
    expiresAt: record.expiresAt === undefined || action === "preserve_and_report" ? undefined : Date.now() + CASE_RETENTION,
  });
}

export const audit = internalQuery({
  args: { caseId: v.id("moderationCases"), paginationOpts: pagination },
  returns: paginationResultValidator(v.object({ action: auditAction, at: v.number() })),
  handler: async (ctx, { caseId, paginationOpts }) => {
    validatePageSize(paginationOpts.numItems);
    const result = await ctx.db.query("moderationAudit").withIndex("by_caseId", (q) => q.eq("caseId", caseId))
      .order("desc").paginate(paginationOpts);
    return { ...result, page: result.page.map(({ action, at }) => ({ action, at })) };
  },
});

const reviewDecision = v.union(
  v.literal("restore"), v.literal("uphold"), v.literal("ban"), v.literal("preserve_and_report"), v.literal("suspend"),
);
const cyberTipline = "https://report.cybertip.org/";

async function reviewCase(ctx: MutationCtx, record: Doc<"moderationCases">, decision: Infer<typeof reviewDecision>) {
  const now = Date.now();
  const status = {
    restore: "restored", uphold: "upheld", ban: "suspended", preserve_and_report: "preserved", suspend: "suspended",
  }[decision] as "restored" | "upheld" | "suspended" | "preserved";
  if (record.status === status) return;
  if (record.status !== "open" && decision !== "restore" && decision !== "preserve_and_report") fail("case_closed");
  const target = await ctx.db.get("guests", record.targetGuestId);
  let penaltyUntil = record.penaltyUntil;
  let penaltyLevel = record.penaltyLevel;
  let suspendedUntil = record.suspendedUntil;
  if (decision === "ban" || decision === "suspend") {
    if (!target || target.deleted) fail("invalid_target");
    const prior = await suspensionForCase(ctx, record._id);
    suspendedUntil = prior?.expiresAt ?? now + (decision === "ban" ? BAN_DURATION : DAY);
    if (!prior) await applyDeviceSuspension(ctx, record._id, target, now, suspendedUntil, decision === "ban");
    penaltyUntil = suspendedUntil;
    penaltyLevel = "ban";
  } else if (decision === "restore") {
    const suspension = await suspensionForCase(ctx, record._id);
    if (suspension || record.status === "suspended") {
      await reverseCaseSuspension(ctx, record._id, record, suspension, "review_corrected");
    }
    if (target && target.renameCaseId === record._id) {
      await ctx.db.patch("guests", target._id, { renameFrom: undefined, renameCaseId: undefined });
    }
    if (target && record.penaltyLevel && record.penaltyLevel !== "ban" && record.reviewedAt === undefined) {
      await ctx.db.patch("guests", target._id, { strikes: Math.max(0, decayedStrikes(target, now) - 1), lastStrikeAt: now });
    }
    penaltyUntil = undefined;
    penaltyLevel = undefined;
  } else if (record.severe && record.status === "open" && !penaltyLevel) {
    penaltyUntil = now + DAY;
    penaltyLevel = "mute";
  }
  // A held case contributes to reporter track record at most once per decision direction.
  if (decision !== "preserve_and_report" && record.reviewedAt === undefined) {
    const reports = await ctx.db.query("reports").withIndex("by_caseId", (q) => q.eq("caseId", record._id)).take(REPORTS_PER_CASE);
    for (const { reporterId } of reports) {
      if (!reporterId) continue;
      const reporter = await ctx.db.get("guests", reporterId);
      if (reporter && !reporter.deleted) {
        await ctx.db.patch("guests", reporterId, {
          reporterRating: reporterWeight((reporter.reporterRating ?? 1) + (decision === "restore" ? -0.5 : 0.25)),
        });
      }
    }
  }
  await ctx.db.patch("moderationCases", record._id, {
    held: false, status, reviewedAt: now, updatedAt: now, suspendedUntil, penaltyLevel, penaltyUntil,
    ...(decision === "preserve_and_report" && { preservedAt: now, expiresAt: undefined }),
    ...(decision !== "preserve_and_report" && !record.preservedAt && record.expiresAt === undefined &&
      { expiresAt: now + CASE_RETENTION }),
  });
  await writeAudit(ctx, record, decision);
}

export const review = internalMutation({
  args: { caseId: v.id("moderationCases"), decision: reviewDecision },
  returns: v.union(v.null(), v.object({ reportingUrl: v.string() })),
  handler: async (ctx, { caseId, decision }) => {
    const record = await ctx.db.get("moderationCases", caseId);
    if (!record) fail("missing_case");
    if (record.appealOf) {
      if (decision !== "restore" && decision !== "uphold") fail("bad_request");
      if (decision === "restore") {
        const related = await ctx.db.get("moderationCases", record.appealOf);
        if (!related) fail("missing_case");
        await reviewCase(ctx, related, decision);
      }
    }
    await reviewCase(ctx, record, decision);
    await invalidateVisibility(ctx);
    return decision === "preserve_and_report" ? { reportingUrl: cyberTipline } : null;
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

async function reverseCaseSuspension(
  ctx: MutationCtx,
  caseId: Id<"moderationCases">,
  record: Doc<"moderationCases"> | null,
  suspension: Doc<"moderationSuspensions"> | null,
  reason: Infer<typeof reversalReason>,
) {
  if (suspension?.reversedAt !== undefined || !suspension && record?.reversedAt !== undefined) return false;
  if (!suspension && record?.status !== "suspended") fail("missing_suspension");

  const now = Date.now();
  const guestId = suspension?.guestId ?? record!.targetGuestId;
  const guest = await ctx.db.get("guests", guestId);
  const legacySuspendedUntil = guest ? await legacySuspension(ctx, guest, now) : undefined;
  if (record) {
    await ctx.db.patch("moderationCases", caseId, {
      status: "reversed", held: false, penaltyUntil: undefined, penaltyLevel: undefined,
      updatedAt: now, reversedAt: now, reversalReason: reason,
    });
    await writeAudit(ctx, record, "reverse_suspension");
  }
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
  return true;
}

export const reverseSuspension = internalMutation({
  args: { caseId: v.id("moderationCases"), reason: reversalReason },
  returns: v.null(),
  handler: async (ctx, { caseId, reason }) => {
    const [record, suspension] = await Promise.all([
      ctx.db.get("moderationCases", caseId), suspensionForCase(ctx, caseId),
    ]);
    if (await reverseCaseSuspension(ctx, caseId, record, suspension, reason)) await invalidateVisibility(ctx);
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
