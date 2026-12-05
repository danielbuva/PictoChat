import { isFeedbackDiagnostics, type FeedbackDiagnostics } from "@dualscreen/shared";
import { detectedGpuTier, useGraphics } from "../graphics/store";
import { useStore } from "../store/profile";
import { recentFeedbackErrors } from "./recentErrors";

type Browser = Pick<FeedbackDiagnostics, "browser" | "browserMajor">;

function browserInfo(userAgent: string): Browser {
  const patterns: readonly [Browser["browser"], RegExp][] = [
    ["Edge", /(?:EdgA?|EdgiOS)\/(\d+)/],
    ["Firefox", /(?:Firefox|FxiOS)\/(\d+)/],
    ["Chrome", /(?:Chrome|CriOS)\/(\d+)/],
    ["Safari", /Version\/(\d+).*Safari\//],
  ];
  for (const [browser, pattern] of patterns) {
    const match = userAgent.match(pattern);
    if (match) {
      const major = Number(match[1]);
      return { browser, ...(major > 0 && major <= 500 && { browserMajor: major }) };
    }
  }
  return { browser: "Other" };
}

function roundedMs(value: number | undefined) {
  if (value === undefined || !Number.isFinite(value) || value <= 0) return undefined;
  return Math.min(60_000, Math.round(value / 50) * 50);
}

/** Read named settings and timing scalars. No URL, resource or error text enters the snapshot. */
export function collectDiagnostics(): FeedbackDiagnostics | undefined {
  const { view, hardware } = useStore.getState();
  const { prefs, effective } = useGraphics.getState();
  const timing = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
  const domReadyMs = roundedMs(timing?.domContentLoadedEventEnd);
  const firstPaintMs = roundedMs(performance.getEntriesByName("first-contentful-paint", "paint")[0]?.startTime);
  const gpuTier = detectedGpuTier();
  const snapshot = {
    ...browserInfo(navigator.userAgent),
    view, model: hardware.model, graphics: prefs.preset,
    modelDetail: effective.detail, frameCap: effective.fps,
    ...(gpuTier !== undefined && { gpuTier }),
    ...(domReadyMs !== undefined && { domReadyMs }),
    ...(firstPaintMs !== undefined && { firstPaintMs }),
    recentErrors: recentFeedbackErrors(),
  };
  if (isFeedbackDiagnostics(snapshot)) return snapshot;
}
