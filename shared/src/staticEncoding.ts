// Prefer Brotli on ties. An implicit identity coding remains the final fallback.
export function staticEncodings(acceptEncoding: string | null | undefined) {
  const weights = new Map<string, number>();
  for (const value of acceptEncoding?.toLowerCase().split(",") ?? []) {
    const [coding, ...params] = value.split(";").map((part) => part.trim());
    if (!coding) continue;
    const encoding = coding === "x-gzip" ? "gzip" : coding;
    const q = params.find((param) => /^q\s*=/.test(param))?.replace(/^q\s*=\s*/, "");
    const weight = q === undefined ? 1 : /^(?:0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/.test(q) ? Number(q) : 0;
    weights.set(encoding, Math.max(weight, weights.get(encoding) ?? 0));
  }
  const wildcard = weights.get("*");
  const identity = weights.get("identity") ?? (wildcard === 0 ? 0 : undefined);
  const compressed = [
    { encoding: "br", suffix: ".br" }, { encoding: "gzip", suffix: ".gz" },
  ].map((candidate) => ({
    ...candidate, weight: weights.get(candidate.encoding) ?? wildcard ?? 0,
  })).filter(({ weight }) => weight > 0 && weight >= (identity ?? 0))
    .sort((a, b) => b.weight - a.weight);
  return [
    ...compressed.map(({ encoding, suffix }) => ({ encoding, suffix })),
    ...(identity === 0 ? [] : [{ encoding: undefined, suffix: "" }]),
  ];
}
