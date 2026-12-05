export const PUBLIC_REPORT_REASONS = [
  "harassment", "unsafe_content", "personal_information", "spam", "other",
  "inappropriate_name", "child_safety", "threats", "illegal_content",
] as const;

export type PublicReportReason = (typeof PUBLIC_REPORT_REASONS)[number];
export const PUBLIC_TEXT_LIMIT = 160;

const CONTROL = /[\p{Cc}\p{Cf}\p{Cs}]/u;
const LINK = /(?:\b(?:https?|ftp|mailto)\s*[:/]|\bwww\s*\.|[\p{L}\p{N}](?:[.][\p{L}\p{N}-]+)*[.](?:[\p{L}]{2,63})(?![\p{L}\p{N}-])|[a-z0-9]。(?:[a-z]{2,63})\b|(?:\d{1,3}\.){3}\d{1,3}|[\p{L}\p{N}]@[\p{L}\p{N}])/iu;
const RESERVED_NAME = /(?:admin(?:istrator)?|mod(?:erator)?|staff|operator|support|official|dualscreenspace)/u;
const ABUSE = /(?:^|[^\p{L}])(?:nigg(?:er|a)s?|fagg?ots?|kikes?|chinks?|wetbacks?|trann(?:y|ies)|retards?|cunts?|fuck(?:er|ing|s)?|kill\s+yourself)(?:$|[^\p{L}])/u;

function comparable(text: string) {
  return text.normalize("NFKD").toLowerCase().replace(/\p{M}/gu, "");
}

function filtered(text: string) {
  const normalized = comparable(text);
  return LINK.test(normalized) || ABUSE.test(normalized) ||
    ABUSE.test(normalized.replace(/[._*\-]/g, "").replace(/[013457]/g, (digit) => "oieast"["013457".indexOf(digit)]));
}

export function isPublicReportReason(value: unknown): value is PublicReportReason {
  return PUBLIC_REPORT_REASONS.some((reason) => reason === value);
}

export function publicNicknameAllowed(value: string) {
  if (!value || value.length > 24 || CONTROL.test(value) || filtered(value)) return false;
  const compact = comparable(value).replace(/[^\p{L}\p{N}]/gu, "");
  return compact.length > 0 && !RESERVED_NAME.test(compact);
}

export function publicTextAllowed(value: string) {
  return value.length <= PUBLIC_TEXT_LIMIT && value.trim().length > 0 && !CONTROL.test(value) && !filtered(value);
}
