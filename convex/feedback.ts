import { isRateLimitError } from "@convex-dev/rate-limiter";
import { v } from "convex/values";
import {
  FEEDBACK_BROWSERS, FEEDBACK_CATEGORIES, FEEDBACK_ERRORS, FEEDBACK_LABELS, FEEDBACK_MODELS, FEEDBACK_PRESETS,
  FEEDBACK_RESULTS, isPreviewFeedback, isPreviewIssueNumber, parseFeedback, PREVIEW_FEEDBACK_LABEL,
  type FeedbackCategory, type FeedbackContent, type FeedbackResult,
} from "../shared/src/feedback";
import { internal } from "./_generated/api";
import { env, internalAction } from "./_generated/server";
import { previewIssueValidator } from "./feedbackReceipts";
import { DAY, restoreMode } from "./model/policy";

const GITHUB_ISSUES_URL = "https://api.github.com/repos/danielbuva/dualscreen-space/issues";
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

function issue(report: FeedbackContent, preview: boolean) {
  if (preview) return {
    title: "Synthetic DualScreen Space preview feedback check",
    labels: [PREVIEW_FEEDBACK_LABEL],
    body: "This issue was created by the operator-authorized synthetic preview probe. It contains no player data.\n\n" + indented(report.description),
  };
  return {
    title: `DualScreen Space feedback: ${FEEDBACK_LABELS[report.category]}`,
    labels: [LABEL[report.category]],
    body: [
      "Submitted through the DualScreen Space feedback form.",
      "### Description",
      indented(report.description),
      ...(report.diagnostics ? ["### Diagnostics", indented(JSON.stringify(report.diagnostics, null, 2))] : []),
    ].join("\n\n"),
  };
}

function toHex(bytes: ArrayBuffer) {
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

// The one synthetic probe has a stable identity across challenges and key rotation.
async function previewFingerprint() {
  return toHex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("pictochat/feedback-preview-probe/v1")));
}

export function feedbackPreviewOpen(now = Date.now()) {
  const expires = env.PICTOCHAT_FEEDBACK_PREVIEW_EXPIRES_AT ?? "";
  return /^\d{13}$/.test(expires) && Number(expires) > now && Number(expires) - now <= DAY;
}

async function fingerprint(secret: string, report: FeedbackContent) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const content = JSON.stringify(["feedback", report.category, report.description.replace(/\s+/gu, " ").toLowerCase()]);
  return toHex(await crypto.subtle.sign("HMAC", key, encoder.encode(content)));
}

interface PreviewIssue { number: number; labelled: boolean }

async function readPreviewIssue(response: Response): Promise<PreviewIssue | undefined> {
  const payload: unknown = await response.json().catch(() => null);
  if (!payload || typeof payload !== "object" || !("number" in payload) || !isPreviewIssueNumber(payload.number)) return;
  const labels = "labels" in payload && Array.isArray(payload.labels) ? payload.labels : [];
  const labelled = labels.some((label: unknown) => label && typeof label === "object" && "name" in label && label.name === PREVIEW_FEEDBACK_LABEL);
  return { number: payload.number, labelled };
}

export const submit = internalAction({
  args: {
    preview: v.optional(v.literal(true)),
    requestId: v.string(),
    bucket: v.string(),
    report: v.object({
      category: choices(FEEDBACK_CATEGORIES),
      description: v.string(),
      acknowledgePublic: v.literal(true),
      diagnostics: v.optional(diagnostics),
    }),
  },
  returns: v.object({ status: choices(FEEDBACK_RESULTS), previewIssue: v.optional(previewIssueValidator) }),
  handler: async (ctx, args): Promise<{ status: FeedbackResult; previewIssue?: PreviewIssue }> => {
    const preview = args.preview === true;
    const token = env.GITHUB_ISSUES_TOKEN?.trim();
    const secret = preview ? env.PICTOCHAT_FEEDBACK_PREVIEW_SECRET : env.PICTOCHAT_FEEDBACK_SECRET;
    if (!token || !secret || !/^[a-f0-9]{64}$/.test(secret) || restoreMode() || (preview && !feedbackPreviewOpen())) {
      return { status: "unavailable" };
    }
    const report = parseFeedback(args.report);
    if (!report || (preview && !isPreviewFeedback(report))) return { status: "invalid" };

    try {
      const reservation = await ctx.runMutation(internal.feedbackReceipts.reserve, {
        requestId: args.requestId,
        bucket: args.bucket,
        fingerprint: preview ? await previewFingerprint() : await fingerprint(secret, report),
      });
      if (reservation.state !== "reserved") {
        const previewIssue = preview && reservation.state === "duplicate" ? reservation.previewIssue : undefined;
        return { status: reservation.state, ...(previewIssue && { previewIssue }) };
      }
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
          body: JSON.stringify(issue(report, preview)),
          redirect: "error",
          signal: AbortSignal.timeout(8_000),
        });
      } catch {
        return { status: "unconfirmed" };
      }
      if (response.status === 201) {
        const previewIssue = preview ? await readPreviewIssue(response) : undefined;
        if (!preview) await response.body?.cancel().catch(() => {});
        await ctx.runMutation(internal.feedbackReceipts.complete, { receiptId: reservation.receiptId, outcome: "submitted",
          ...(previewIssue && { previewIssue }) });
        return { status: preview && !previewIssue?.labelled ? "unconfirmed" : "submitted", ...(previewIssue && { previewIssue }) };
      }
      await response.body?.cancel().catch(() => {});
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
