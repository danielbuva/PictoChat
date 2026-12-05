export const FEEDBACK_CATEGORIES = ["bug", "suggestion", "documentation"] as const;
export type FeedbackCategory = typeof FEEDBACK_CATEGORIES[number];
export const FEEDBACK_LABELS: Record<FeedbackCategory, string> = {
  bug: "Bug report",
  suggestion: "Feature suggestion",
  documentation: "Documentation",
};
export const FEEDBACK_MIN_DESCRIPTION = 20;
export const FEEDBACK_MIN_LETTERS = 12;
export const FEEDBACK_MAX_DESCRIPTION = 1200;
export const FEEDBACK_MAX_REQUEST = 8192;
export const FEEDBACK_WAIT_MS = 1500;
export const FEEDBACK_CHALLENGE_LIFETIME = 60 * 60 * 1000;
export const FEEDBACK_ERRORS = ["renderer", "graphics"] as const;
export type FeedbackError = typeof FEEDBACK_ERRORS[number];

export const FEEDBACK_BROWSERS = ["Chrome", "Edge", "Firefox", "Safari", "Other"] as const;
export const FEEDBACK_MODELS = ["lite", "phat", "dsi", "dsixl"] as const;
export const FEEDBACK_PRESETS = ["auto", "high", "medium", "low"] as const;

export interface FeedbackDiagnostics {
  browser: typeof FEEDBACK_BROWSERS[number];
  browserMajor?: number;
  view: "flat" | "3d";
  model: typeof FEEDBACK_MODELS[number];
  graphics: typeof FEEDBACK_PRESETS[number];
  gpuTier?: 0 | 1 | 2 | 3;
  modelDetail: "final" | "low";
  frameCap: 30 | 60;
  domReadyMs?: number;
  firstPaintMs?: number;
  recentErrors: FeedbackError[];
}

export interface FeedbackContent {
  category: FeedbackCategory;
  description: string;
  acknowledgePublic: true;
  diagnostics?: FeedbackDiagnostics;
}

export const PREVIEW_FEEDBACK_REPORT = {
  category: "bug", description: "This is a synthetic DualScreen Space feedback delivery check.", acknowledgePublic: true,
} as const satisfies FeedbackContent;

export const PREVIEW_FEEDBACK_LABEL = "feedback-preview";

export function isPreviewFeedback(report: FeedbackContent) {
  return report.category === PREVIEW_FEEDBACK_REPORT.category && report.description === PREVIEW_FEEDBACK_REPORT.description
    && report.diagnostics === undefined;
}

export function isPreviewIssueNumber(number: unknown): number is number {
  return typeof number === "number" && Number.isSafeInteger(number) && number > 0;
}

export const FEEDBACK_RESULTS = ["submitted", "duplicate", "unconfirmed", "unavailable", "rate_limited", "invalid", "expired"] as const;
export type FeedbackResult = typeof FEEDBACK_RESULTS[number];

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnly(record: Record<string, unknown>, keys: readonly string[]) {
  return Object.keys(record).every((key) => keys.includes(key));
}

function oneOf<T extends readonly (string | number)[]>(values: T, value: unknown): value is T[number] {
  return values.some((candidate) => candidate === value);
}

function optionalInteger(value: unknown, min: number, max: number) {
  return value === undefined || typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max;
}

export function isFeedbackDiagnostics(value: unknown): value is FeedbackDiagnostics {
  if (!record(value) || !hasOnly(value, [
    "browser", "browserMajor", "view", "model", "graphics", "gpuTier", "modelDetail", "frameCap", "domReadyMs", "firstPaintMs", "recentErrors",
  ])) return false;
  const { browser, browserMajor, view, model, graphics, gpuTier, modelDetail, frameCap, domReadyMs, firstPaintMs, recentErrors } = value;
  return oneOf(FEEDBACK_BROWSERS, browser) && optionalInteger(browserMajor, 1, 500)
    && (view === "flat" || view === "3d") && oneOf(FEEDBACK_MODELS, model) && oneOf(FEEDBACK_PRESETS, graphics)
    && optionalInteger(gpuTier, 0, 3) && (modelDetail === "final" || modelDetail === "low")
    && (frameCap === 30 || frameCap === 60)
    && optionalInteger(domReadyMs, 0, 60_000) && optionalInteger(firstPaintMs, 0, 60_000)
    && Array.isArray(recentErrors) && recentErrors.length <= FEEDBACK_ERRORS.length
    && recentErrors.every((code) => oneOf(FEEDBACK_ERRORS, code)) && new Set(recentErrors).size === recentErrors.length;
}

export function normalizeFeedbackDescription(value: unknown) {
  if (typeof value !== "string" || value.length > FEEDBACK_MAX_DESCRIPTION) return null;
  const description = value.normalize("NFC").trim().replace(/\r\n?/g, "\n").replace(/[\t\p{Zs}]+/gu, " ");
  if (description.length < FEEDBACK_MIN_DESCRIPTION || description.length > FEEDBACK_MAX_DESCRIPTION) return null;
  // Reject common forms of private data and pasted logs. Human-entered prose still
  // needs the public warning and acknowledgement because its meaning is unrestricted.
  const potentialPrivateData =
    /(?:\b(?:https?|ftp|file|data|blob|wss?):|\bwww\.|\b(?:[a-z0-9-]+\.)+(?:com|net|org|io|dev|app|edu)(?:\b|\/)|[@<>]|^\s*at\s+[^\n]*:\d+:\d+\)?$|\b[\w.-]+\.(?:nds|gba|dsi|dsv|sav|srm|firmware|rom|bios|zip|7z|rar)\b|\b[0-9a-f]{32,}\b|\b(?:room|invite|session)\s+(?:code|id)\s*[:=]?\s*\b(?=[a-z\d]*\d)[a-z\d]{4,16}\b|[?&]s=|(?:\d[\s().-]*){7,})/imu;
  const roomCode = [...description.matchAll(/\b(?:room|invite|session)\s+(?:code|id)\s*[:=]?\s*["']?([a-z\d]{4,16})\b/giu)]
    .some((match) => /^[A-Z\d]+$/.test(match[1]));
  if (roomCode || potentialPrivateData.test(description) || /[^\S\n ]|[\p{Cc}\p{Cf}]/u.test(description.replace(/\n/g, ""))) return null;
  if ((description.match(/\p{L}/gu)?.length ?? 0) < FEEDBACK_MIN_LETTERS) return null;
  return description;
}

export function parseFeedback(value: unknown): FeedbackContent | null {
  if (!record(value) || !hasOnly(value, ["category", "description", "acknowledgePublic", "diagnostics"])) return null;
  const { category, acknowledgePublic, diagnostics } = value;
  const description = normalizeFeedbackDescription(value.description);
  if (!oneOf(FEEDBACK_CATEGORIES, category) || acknowledgePublic !== true || !description ||
      (diagnostics !== undefined && !isFeedbackDiagnostics(diagnostics))) return null;
  return { category, description, acknowledgePublic, ...(diagnostics && { diagnostics }) };
}

export function isFeedbackResult(value: unknown): value is FeedbackResult {
  return oneOf(FEEDBACK_RESULTS, value);
}
