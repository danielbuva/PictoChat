import { isRateLimitError } from "@convex-dev/rate-limiter";
import { v } from "convex/values";
import {
  FEEDBACK_BROWSERS, FEEDBACK_CATEGORIES, FEEDBACK_ERRORS, FEEDBACK_LABELS, FEEDBACK_MODELS, FEEDBACK_PRESETS,
  FEEDBACK_RESULTS, parseFeedback, type FeedbackCategory, type FeedbackContent, type FeedbackResult,
} from "../shared/src/feedback";
import { internal } from "./_generated/api";
import { env, internalAction } from "./_generated/server";

const GITHUB_ISSUES_URL = "https://api.github.com/repos/danielbuva/PictoChat/issues";
const LABEL: Record<FeedbackCategory, string> = { bug: "bug", suggestion: "enhancement", documentation: "documentation" };

function choices<const T extends readonly (string | number)[]>(values: T) {
  return v.union(...values.map((value) => v.literal<T[number]>(value)));
}

const diagnostics = v.object({
  browser: choices(FEEDBACK_BROWSERS),
  browserMajor: v.optional(v.number()),
  view: choices(["3d", "flat"]),
  model: choices(FEEDBACK_MODELS),
  graphics: choices(FEEDBACK_PRESETS),
  gpuTier: v.optional(choices([0, 1, 2, 3])),
  modelDetail: choices(["final", "low"]),
  frameCap: choices([30, 60]),
  domReadyMs: v.optional(v.number()),
  firstPaintMs: v.optional(v.number()),
  recentErrors: v.array(choices(FEEDBACK_ERRORS)),
});

function indented(text: string) {
  // A code block renders the reporter's description without Markdown, mentions
  // or embedded media. The form accepts plain symptom descriptions only.
  return text.split("\n").map((line) => "    " + line).join("\n");
}

function issue(report: FeedbackContent) {
  return {
    title: `PictoChat feedback: ${FEEDBACK_LABELS[report.category]}`,
    labels: [LABEL[report.category]],
    body: [
      "Submitted through the PictoChat feedback form.",
      "### Description",
      indented(report.description),
      ...(report.diagnostics ? ["### Diagnostics", indented(JSON.stringify(report.diagnostics, null, 2))] : []),
    ].join("\n\n"),
  };
}

async function fingerprint(secret: string, report: FeedbackContent) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const content = JSON.stringify(["feedback", report.category, report.description.replace(/\s+/gu, " ").toLowerCase()]);
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(content)));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export const submit = internalAction({
  args: {
    requestId: v.string(),
    bucket: v.string(),
    report: v.object({
      category: choices(FEEDBACK_CATEGORIES),
      description: v.string(),
      acknowledgePublic: v.literal(true),
      diagnostics: v.optional(diagnostics),
    }),
  },
  returns: v.object({ status: choices(FEEDBACK_RESULTS) }),
  handler: async (ctx, args): Promise<{ status: FeedbackResult }> => {
    const token = env.GITHUB_ISSUES_TOKEN?.trim();
    const secret = env.PICTOCHAT_FEEDBACK_SECRET;
    if (!token || !secret || !/^[a-f0-9]{64}$/.test(secret)) return { status: "unavailable" };
    const report = parseFeedback(args.report);
    if (!report) return { status: "invalid" };

    try {
      const reservation = await ctx.runMutation(internal.feedbackReceipts.reserve, {
        requestId: args.requestId,
        bucket: args.bucket,
        fingerprint: await fingerprint(secret, report),
      });
      if (reservation.state !== "reserved") return { status: reservation.state };
      let response: Response;
      try {
        response = await fetch(GITHUB_ISSUES_URL, {
          method: "POST",
          headers: {
            Accept: "application/vnd.github+json",
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
            "User-Agent": "PictoChat-feedback",
            "X-GitHub-Api-Version": "2026-03-10",
          },
          body: JSON.stringify(issue(report)),
          redirect: "error",
          signal: AbortSignal.timeout(8_000),
        });
      } catch {
        return { status: "unconfirmed" };
      }
      await response.body?.cancel().catch(() => {});
      if (response.status === 201) {
        await ctx.runMutation(internal.feedbackReceipts.complete, { receiptId: reservation.receiptId, outcome: "submitted" });
        return { status: "submitted" };
      }
      // Back off after transport failures and uncertain server errors. Retain the
      // claim so retrying a POST that GitHub might have processed cannot duplicate it.
      if (![400, 401, 403, 404, 410, 422, 429].includes(response.status)) return { status: "unconfirmed" };
      await ctx.runMutation(internal.feedbackReceipts.complete, { receiptId: reservation.receiptId, outcome: "rejected" });
      return { status: response.status === 429 ? "rate_limited" : "unavailable" };
    } catch (error) {
      if (isRateLimitError(error)) return { status: "rate_limited" };
      return { status: "unconfirmed" };
    }
  },
});
