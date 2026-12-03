export const thresholds = {
  "cold.fcpMs": "upper",
  "cold.firstConsoleMs": "upper",
  "cold.finalModelMs": "upper",
  "warm.fcpMs": "upper",
  "warm.firstConsoleMs": "upper",
  "warm.finalModelMs": "upper",
  "modelSwitch.firstVisualMs": "upper",
  "modelSwitch.finalMs": "upper",
  "memory.jsHeapBytes": "upper",
  "memory.backingStorageBytes": "upper",
  "memory.geometryBytes": "upper",
  "frames.idleP95Ms": "upper",
  "frames.drawingP95Ms": "upper",
  "frames.gameplayP95Ms": "upper",
  "core.unthrottledFps": "lower",
};

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// Exact one-sided sign test around the allowed regression. The probability
// describes each metric's consistency, independently of other metrics.
function signProbability(overLimit, count) {
  let term = 2 ** -count;
  let tail = 0;
  for (let positive = 0; positive <= count; positive++) {
    if (positive >= overLimit) tail += term;
    term *= (count - positive) / (positive + 1);
  }
  return tail;
}

export function readRuntimePolicy(policy) {
  if (!/^[0-9a-f]{40}$/.test(policy.revision) || !policy.exceptions || Array.isArray(policy.exceptions) || typeof policy.exceptions !== "object") {
    throw new Error("Runtime policy requires a full reference revision and an exceptions object");
  }
  for (const [key, exception] of Object.entries(policy.exceptions)) {
    if (!Object.hasOwn(thresholds, key)) throw new Error(`Unknown runtime metric in exceptions: ${key}`);
    if (!exception || !Number.isFinite(exception.maxRegressionPercent) || exception.maxRegressionPercent < 5 ||
        typeof exception.reason !== "string" || !exception.reason.trim() ||
        typeof exception.evidence !== "string" || !exception.evidence.trim()) {
      throw new Error(`Runtime exception for ${key} requires a numeric limit, written reason, and measurement reference`);
    }
  }
  return policy;
}

export function compareRuntime(pairs, policy) {
  if (!pairs.length) throw new Error("No paired runtime samples");
  return Object.entries(thresholds).map(([name, direction]) => {
    const [group, key] = name.split(".");
    const before = [];
    const after = [];
    const regressions = [];
    for (const { reference, candidate } of pairs) {
      const baseline = reference[group]?.[key];
      const measured = candidate[group]?.[key];
      if (!Number.isFinite(baseline) || baseline <= 0 || !Number.isFinite(measured) || measured <= 0) {
        throw new Error(`Missing or invalid measurement for ${name}`);
      }
      before.push(baseline);
      after.push(measured);
      regressions.push(100 * (direction === "lower" ? baseline - measured : measured - baseline) / baseline);
    }
    const regressionPercent = median(regressions);
    const exception = policy.exceptions[name];
    const limitPercent = exception?.maxRegressionPercent ?? 5;
    const limitWithRounding = limitPercent + 1e-9;
    const exceeded = regressionPercent > limitWithRounding;
    const pairsOverLimit = regressions.filter((value) => value > limitWithRounding).length;
    const probability = signProbability(pairsOverLimit, pairs.length);
    const result = !exceeded ? "within limit" : probability <= 0.05 ? "regression" : "inconclusive";
    return { name, referenceMedian: median(before), candidateMedian: median(after), regressionPercent, limitPercent,
      exceeded, result, pairsOverLimit, probability, exception };
  });
}
