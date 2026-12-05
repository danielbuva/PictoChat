import { afterEach, expect, it, vi } from "vitest";
import { startupMetrics } from "../../scripts/runtime-profile.mjs";

// Run the serializable page callback against controlled browser timing entries.
const page = { evaluate: async <T>(callback: () => T) => callback() };
const entryUrl = "https://example.test/assets/index-app.js";

afterEach(() => vi.unstubAllGlobals());

it("reports native startup milestones without changing the measured timings", async () => {
  vi.stubGlobal("window", { __perceived: {
    poster: 145, posterLoad: 132, posterSource: "saved-poster",
    firstLive: 180, firstFinal: 250, firstQuality: "preview",
    tasks: [{ startTime: 65, duration: 58 }, { startTime: 170, duration: 60 }, { startTime: 260, duration: 70 }],
  } });
  vi.stubGlobal("document", { querySelector: vi.fn().mockReturnValue({ src: entryUrl }) });
  const requests = vi.fn((name, type) => {
    if (name === "first-contentful-paint") return [{ startTime: 125 }];
    if (name === entryUrl && type === "resource") return [{
      startTime: 28, requestStart: 28, responseStart: 29, responseEnd: 31, transferSize: 0, deliveryType: "cache",
    }];
    return [];
  });
  vi.stubGlobal("performance", {
    getEntriesByName: requests,
    getEntriesByType: vi.fn().mockReturnValue([{
      startTime: 0, requestStart: 5, responseStart: 20, responseEnd: 35, transferSize: 1000,
      domInteractive: 62, domContentLoadedEventEnd: 169,
    }]),
  });

  expect(await startupMetrics(page)).toEqual({
    fcpMs: 125, firstConsoleMs: 145, firstConsoleSource: "saved-poster", posterMs: 145,
    firstLiveMs: 180, firstLiveQuality: "preview", finalModelMs: 250,
    diagnostics: {
      navigation: { startMs: 0, requestStartMs: 5, responseStartMs: 20, responseEndMs: 35, transferBytes: 1000,
        deliveryType: null, domInteractiveMs: 62, domContentLoadedMs: 169 },
      entryScript: { startMs: 28, requestStartMs: 28, responseStartMs: 29, responseEndMs: 31, transferBytes: 0, deliveryType: "cache" },
      posterLoadMs: 132,
      longTasks: [{ startMs: 65, durationMs: 58 }, { startMs: 170, durationMs: 60 }],
    },
  });
});

it("keeps startup metrics usable without optional native diagnostic entries", async () => {
  vi.stubGlobal("window", { __perceived: { firstLive: 180, firstFinal: 250, firstQuality: "preview", tasks: [] } });
  vi.stubGlobal("document", { querySelector: () => null });
  vi.stubGlobal("performance", {
    getEntriesByName: () => [{ startTime: 125 }],
    getEntriesByType: () => [],
  });

  expect(await startupMetrics(page)).toMatchObject({
    fcpMs: 125, firstConsoleMs: 180, firstConsoleSource: "preview", finalModelMs: 250,
    diagnostics: { navigation: null, entryScript: null, posterLoadMs: null, longTasks: [] },
  });
});
