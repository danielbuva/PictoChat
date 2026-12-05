import { createHash } from "node:crypto";
import { ANALYTICS_ASSET, ANALYTICS_COLLECTOR, ANALYTICS_ORIGIN, ANALYTICS_SCRIPT } from "../../shared/src/webAnalytics";
import { ANALYTICS_BOOTSTRAP } from "../../shared/src/webAnalyticsMarkup";

const bootstrapHash = createHash("sha256").update(ANALYTICS_BOOTSTRAP).digest("base64");
const contentSecurityPolicy = [
  "default-src 'none'",
  `script-src 'sha256-${bootstrapHash}' ${ANALYTICS_SCRIPT}`,
  `connect-src ${ANALYTICS_COLLECTOR}`,
  "sandbox allow-scripts",
  `frame-ancestors ${ANALYTICS_ORIGIN}`,
  "base-uri 'none'",
  "form-action 'none'",
].join("; ");

export async function webAnalyticsDocument(request: Request, assets: Fetcher, canonicalOrigin?: string) {
  const url = new URL(request.url);
  const unavailable = () => new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  if (request.method !== "GET" || canonicalOrigin !== ANALYTICS_ORIGIN || url.origin !== ANALYTICS_ORIGIN || url.search) {
    return unavailable();
  }
  const asset = await assets.fetch(new Request(new URL(ANALYTICS_ASSET, url)));
  if (!asset.ok || !asset.headers.get("Content-Type")?.startsWith("text/plain")) return unavailable();
  return new Response(asset.body, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": contentSecurityPolicy,
      "Referrer-Policy": "strict-origin",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store",
    },
  });
}
