import { FEEDBACK_BROWSERS, FEEDBACK_MODELS, FEEDBACK_PRESETS } from "./feedback";

export const DIAGNOSTIC_REPORT_PATH = "/api/diagnostic-report";
export const DIAGNOSTIC_FRAME_LIMIT = 6;
const scriptGroups = ["app", "console", "chat", "device"] as const;

export const diagnosticMessages = {
  runtime: "An app error interrupted the page.",
  rejection: "An app operation did not complete.",
} as const;

export type DiagnosticCategory = keyof typeof diagnosticMessages;
export type DiagnosticScriptGroup = typeof scriptGroups[number];
export interface DiagnosticFrame {
  group: DiagnosticScriptGroup;
  line: number;
  column: number;
}
export interface DiagnosticReport {
  category: DiagnosticCategory;
  browser: typeof FEEDBACK_BROWSERS[number];
  model: typeof FEEDBACK_MODELS[number];
  preset: typeof FEEDBACK_PRESETS[number];
  stack: DiagnosticFrame[];
}

function objectWithKeys(value: unknown, keys: string[]): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const supplied = Object.keys(value);
  return supplied.length === keys.length && supplied.every((key) => keys.includes(key));
}

function isOneOf<T extends string>(choices: readonly T[], value: unknown): value is T {
  return choices.some((choice) => choice === value);
}

function coordinate(value: unknown, maximum: number): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 1 && value <= maximum;
}

export function diagnosticFrame(group: unknown, line: unknown, column: unknown): DiagnosticFrame | null {
  if (!isOneOf(scriptGroups, group) || !coordinate(line, 200_000) || !coordinate(column, 1_000_000)) return null;
  return { group, line, column };
}

/** Reject extra fields and rebuild the only shape that can reach storage. */
export function parseDiagnosticReport(value: unknown): DiagnosticReport | null {
  if (!objectWithKeys(value, ["category", "browser", "model", "preset", "stack"])) return null;
  const { category, browser, model, preset, stack } = value;
  if ((category !== "runtime" && category !== "rejection") || !isOneOf(FEEDBACK_BROWSERS, browser) ||
      !isOneOf(FEEDBACK_MODELS, model) || !isOneOf(FEEDBACK_PRESETS, preset) ||
      !Array.isArray(stack) || stack.length < 1 || stack.length > DIAGNOSTIC_FRAME_LIMIT) return null;

  const frames: DiagnosticFrame[] = [];
  for (const candidate of stack) {
    if (!objectWithKeys(candidate, ["group", "line", "column"])) return null;
    const frame = diagnosticFrame(candidate.group, candidate.line, candidate.column);
    if (!frame) return null;
    frames.push(frame);
  }
  return { category, browser, model, preset, stack: frames };
}
