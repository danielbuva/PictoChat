import type { FeedbackError } from "@dualscreen/shared";

const errors: Partial<Record<FeedbackError, number>> = {};

export function noteFeedbackError(code: FeedbackError) {
  errors[code] = Date.now();
}

export function recentFeedbackErrors(): FeedbackError[] {
  const since = Date.now() - 10 * 60_000;
  return (Object.keys(errors) as FeedbackError[]).filter((code) => (errors[code] ?? 0) >= since);
}
