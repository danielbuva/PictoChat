import { RateLimiter } from "@convex-dev/rate-limiter";
import { v } from "convex/values";
import { components, internal } from "./_generated/api";
import { internalMutation } from "./_generated/server";
import { DAY, HOUR } from "./model/policy";
import { isPreviewIssueNumber } from "../shared/src/feedback";

const limits = new RateLimiter(components.rateLimiter, {
  feedbackAll: { kind: "token bucket", rate: 20, period: DAY, capacity: 4 },
  feedbackBucket: { kind: "token bucket", rate: 2, period: HOUR, capacity: 2 },
});
const RETENTION = 7 * DAY;
export const previewIssueValidator = v.object({ number: v.number(), labelled: v.boolean() });

export const reserve = internalMutation({
  args: { requestId: v.string(), fingerprint: v.string(), bucket: v.string() },
  returns: v.union(
    v.object({ state: v.literal("reserved"), receiptId: v.id("feedbackReceipts") }),
    v.object({ state: v.literal("duplicate"), previewIssue: v.optional(previewIssueValidator) }),
    v.object({ state: v.literal("unconfirmed") }),
    v.object({ state: v.literal("invalid") }),
  ),
  handler: async (ctx, { requestId, fingerprint, bucket }) => {
    if (!/^[a-f0-9]{32}$/.test(requestId) || !/^[a-f0-9]{64}$/.test(fingerprint) || !/^[a-f0-9]{2}$/.test(bucket)) {
      return { state: "invalid" } as const;
    }
    const now = Date.now();
    const priorRequest = await ctx.db.query("feedbackReceipts")
      .withIndex("by_requestId_and_expiresAt", (q) => q.eq("requestId", requestId).gt("expiresAt", now)).first();
    if (priorRequest && priorRequest.fingerprint !== fingerprint) return { state: "invalid" } as const;
    const prior = priorRequest ?? await ctx.db.query("feedbackReceipts")
      .withIndex("by_fingerprint_and_expiresAt", (q) => q.eq("fingerprint", fingerprint).gt("expiresAt", now)).first();
    if (prior?.state === "submitted") return { state: "duplicate", ...(prior.previewIssue && { previewIssue: prior.previewIssue }) } as const;
    if (prior) return { state: "unconfirmed" } as const;

    await limits.limit(ctx, "feedbackBucket", { key: bucket, throws: true });
    await limits.limit(ctx, "feedbackAll", { throws: true });
    const expiresAt = now + RETENTION;
    const receiptId = await ctx.db.insert("feedbackReceipts", { requestId, fingerprint, state: "pending", expiresAt });
    await ctx.scheduler.runAt(expiresAt, internal.feedbackReceipts.expire, { receiptId });
    return { state: "reserved", receiptId } as const;
  },
});

export const complete = internalMutation({
  args: { receiptId: v.id("feedbackReceipts"), outcome: v.union(v.literal("submitted"), v.literal("rejected")),
    previewIssue: v.optional(previewIssueValidator) },
  returns: v.null(),
  handler: async (ctx, { receiptId, outcome, previewIssue }) => {
    if ((await ctx.db.get("feedbackReceipts", receiptId))?.state !== "pending") return null;
    if (outcome === "submitted") {
      await ctx.db.patch("feedbackReceipts", receiptId, { state: "submitted",
        ...(previewIssue && isPreviewIssueNumber(previewIssue.number) && { previewIssue }) });
    }
    else await ctx.db.delete("feedbackReceipts", receiptId);
    return null;
  },
});

export const expire = internalMutation({
  args: { receiptId: v.id("feedbackReceipts") },
  returns: v.null(),
  handler: async (ctx, { receiptId }) => {
    const receipt = await ctx.db.get("feedbackReceipts", receiptId);
    if (receipt && receipt.expiresAt <= Date.now()) await ctx.db.delete("feedbackReceipts", receiptId);
    return null;
  },
});
