import { createHash } from "node:crypto";
import { expect, it, vi } from "vitest";
import { staticSecurityHeaders } from "../../server/src/securityHeaders";
import {
  ANALYTICS_ASSET, ANALYTICS_COLLECTOR, ANALYTICS_ORIGIN, ANALYTICS_PATH, ANALYTICS_SCRIPT,
} from "../../shared/src/webAnalytics";
import { ANALYTICS_BOOTSTRAP } from "../../shared/src/webAnalyticsMarkup";
import { webAnalyticsDocument } from "../../worker/src/webAnalytics";

const url = ANALYTICS_ORIGIN + ANALYTICS_PATH;

it("adds only the fixed frame URL to the token-enabled top-page policy", () => {
  const disabled = staticSecurityHeaders("/does-not-exist")(undefined);
  const enabled = staticSecurityHeaders("/does-not-exist", undefined, true)(undefined);
  expect(disabled["content-security-policy"]).not.toContain("frame-src");
  expect(enabled["content-security-policy"]).toContain(`frame-src ${url}`);
  expect(enabled["content-security-policy"]).not.toContain("cloudflareinsights.com");
  expect(enabled["x-frame-options"]).toBe("DENY");
});

it("allows the challenge origin only for scripts and frames in public-room builds", () => {
  const origin = "https://challenges.cloudflare.com";
  const privatePolicy = staticSecurityHeaders("/does-not-exist", undefined, true)(undefined)["content-security-policy"];
  const publicPolicy = staticSecurityHeaders("/does-not-exist", undefined, true, true)(undefined)["content-security-policy"];
  expect(privatePolicy).not.toContain(origin);
  expect(publicPolicy.split("; ").filter((rule) => rule.includes(origin))).toEqual([
    `script-src 'self' 'wasm-unsafe-eval' ${origin}`,
    `frame-src ${url} ${origin}`,
  ]);
});

it.each([
  [url + "?s=PRIVATE-INVITE", "GET", ANALYTICS_ORIGIN],
  [url.replace("dualscreen.space", "preview.dualscreen.space"), "GET", ANALYTICS_ORIGIN],
  [url.replace("https:", "http:"), "GET", ANALYTICS_ORIGIN],
  [url.replace("dualscreen.space", "dualscreen.space:444"), "GET", ANALYTICS_ORIGIN],
  [url, "HEAD", ANALYTICS_ORIGIN],
  [url, "GET", undefined],
])("rejects an ineligible frame request %s %s %s before looking up assets", async (address, method, origin) => {
  const fetch = vi.fn();
  expect((await webAnalyticsDocument(new Request(address, { method }), { fetch }, origin)).status).toBe(404);
  expect(fetch).not.toHaveBeenCalled();
});

it("fails closed on a missing or an unexpected build asset", async () => {
  const missing = { fetch: async () => new Response(null, { status: 404 }) };
  const wrong = { fetch: async () => new Response("app shell", { headers: { "Content-Type": "text/html" } }) };
  for (const assets of [missing, wrong]) {
    const response = await webAnalyticsDocument(new Request(url), assets, ANALYTICS_ORIGIN);
    expect(response.status).toBe(404);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  }
});

it("serves only the isolated build document with its hash-bound policy", async () => {
  const fetch = vi.fn(async (_request: Request) => new Response("analytics", { headers: { "Content-Type": "text/plain" } }));
  const response = await webAnalyticsDocument(new Request(url, {
    headers: { Referer: `${ANALYTICS_ORIGIN}/?s=PRIVATE-INVITE` },
  }), { fetch }, ANALYTICS_ORIGIN);
  expect(response.status).toBe(200);
  expect(await response.text()).toBe("analytics");
  expect(fetch.mock.calls[0][0].url).toBe(ANALYTICS_ORIGIN + ANALYTICS_ASSET);
  expect(fetch.mock.calls[0][0].headers.has("referer")).toBe(false);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  const hash = createHash("sha256").update(ANALYTICS_BOOTSTRAP).digest("base64");
  expect(response.headers.get("Content-Security-Policy")).toContain(`script-src 'sha256-${hash}' ${ANALYTICS_SCRIPT}`);
  expect(response.headers.get("Content-Security-Policy")).toContain(`connect-src ${ANALYTICS_COLLECTOR}; sandbox allow-scripts; frame-ancestors ${ANALYTICS_ORIGIN}`);
});
