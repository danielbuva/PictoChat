export const runtimeObservation = { variantTimeoutMs: 180_000, comparisonTimeoutMs: 60 * 60_000 };

export async function observeRuntimeVariant({ label, deadline, onProgress }, measure) {
  const startedAt = performance.now();
  const remainingMs = deadline - startedAt;
  if (remainingMs <= 0) throw new Error("Runtime comparison reached its deadline before all pairs completed");
  const availableMs = Math.min(runtimeObservation.variantTimeoutMs, remainingMs);
  const controller = new AbortController();
  let finished = false;
  const progress = (phase) => {
    if (!finished && !controller.signal.aborted) onProgress(phase, Math.round(performance.now() - startedAt));
  };
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const error = new Error(`${label} did not complete within its measurement deadline (${Math.round(availableMs)} ms)`);
      reject(error);
      controller.abort(error);
    }, availableMs);
    timer.unref();
  });
  try {
    return await Promise.race([timeout, measure({ progress, signal: controller.signal })]);
  } finally {
    finished = true;
    clearTimeout(timer);
  }
}
