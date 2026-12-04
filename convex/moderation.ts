import { paginationResultValidator } from "convex/server";
import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";
import { findMember } from "./model/guests";
import { DAY, REPORTS_PER_CASE, caseStatus, drawing, fail, invalidateVisibility, publicConfig, reason, restoreMode, room } from "./model/policy";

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
});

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
  args: { status: caseStatus, paginationOpts: v.object({ numItems: v.number(), cursor: v.union(v.string(), v.null()) }) },
  returns: paginationResultValidator(caseRecord),
  handler: async (ctx, { status, paginationOpts }) => {
    if (!Number.isSafeInteger(paginationOpts.numItems) || paginationOpts.numItems < 1 || paginationOpts.numItems > 50) {
      fail("bad_request");
    }
    const result = await ctx.db.query("moderationCases")
      .withIndex("by_status_and_updatedAt", (q) => q.eq("status", status))
      .order("desc")
      .paginate(paginationOpts);
    return {
      ...result,
      page: result.page.map(({ _id, room, targetGuestId, status, held, reportCount, updatedAt, reviewedAt, suspendedUntil }) =>
        ({ caseId: _id, room, targetGuestId, status, held, reportCount, updatedAt, reviewedAt, suspendedUntil })),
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
  })),
  handler: async (ctx, { caseId }) => {
    const record = await ctx.db.get("moderationCases", caseId);
    if (!record) return [];
    const guest = await ctx.db.get("guests", record.targetGuestId);
    const redact = !guest || guest.deleted;
    const reports = await ctx.db.query("reports")
      .withIndex("by_caseId", (q) => q.eq("caseId", caseId))
      .take(REPORTS_PER_CASE);
    return reports.map(({ _creationTime, reason, nickname, color, drawing }) => ({
      reportedAt: _creationTime, reason, ...(!redact && { nickname, color, drawing }),
    }));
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
      suspendedUntil = Math.max(target?.suspendedUntil ?? 0, now + DAY);
      if (target && !target.deleted) {
        await ctx.db.patch("guests", target._id, { suspendedUntil });
        const member = await findMember(ctx, target._id);
        if (member) await ctx.db.delete("members", member._id);
      }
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
