import { validSessionCode } from "@pictochat/shared";
import { DIAGNOSTIC_REPORT_PATH } from "../../shared/src/diagnosticReport";
import { networkBucket } from "../../server/src/ip";
import {
  createFeedbackRelay, FEEDBACK_PREPARE, FEEDBACK_SUBMIT, PREVIEW_FEEDBACK_PREPARE, PREVIEW_FEEDBACK_SUBMIT,
} from "../../shared/relay/feedback";
import { PrivateRoom, PRIVATE_ROOM_HEADER } from "./PrivateRoom";
import { serveMesh } from "./static";
import { HealthAlert, runScheduledHealth, type HealthEnvironment } from "./scheduledHealth";
import { receiveDiagnosticReport, type DiagnosticReportBindings } from "./diagnosticReports";
import { webAnalyticsDocument } from "./webAnalytics";
import { ANALYTICS_PATH } from "../../shared/src/webAnalytics";

import { PublicRooms } from "./PublicRooms";
import { drainPublicAlerts, publicNetwork, type PublicBindings } from "./publicServices";

export { HealthAlert, PrivateRoom, PublicRooms };

interface RelayEnvironment extends HealthEnvironment, DiagnosticReportBindings, PublicBindings {
  ASSETS: Fetcher;
  PRIVATE_ROOMS: DurableObjectNamespace<PrivateRoom>;
  RELAY_IP_LIMIT: RateLimit;
  RELAY_DEVICE_LIMIT: RateLimit;
  ALLOWED_ORIGINS?: string;
  RELAY_DIAGNOSTICS?: string;
  PICTOCHAT_FEEDBACK_SUBMISSION?: string;
  PICTOCHAT_FEEDBACK_PREVIEW_PROBE?: string;
  CONVEX_SITE_URL?: string;
  PICTOCHAT_FEEDBACK_SECRET?: string;
  PICTOCHAT_FEEDBACK_PREVIEW_SECRET?: string;
  PICTOCHAT_FEEDBACK_PREVIEW_TRIGGER_SECRET?: string;
  PICTOCHAT_RELAY_SECRET?: string;
  PICTOCHAT_COHORT_KEY?: string;
  PUBLIC_ROOMS?: DurableObjectNamespace<PublicRooms>;
  PUBLIC_IP_LIMIT?: RateLimit;
}

const DEVICE_ID = /^[a-f0-9]{32}$/;
const localHost = new Set(["localhost", "127.0.0.1", "[::1]"]);
const feedbackRelays = new WeakMap<RelayEnvironment, { regular: ReturnType<typeof createFeedbackRelay>; preview: ReturnType<typeof createFeedbackRelay> }>();

function feedbackRelaysFor(env: RelayEnvironment) {
  let relays = feedbackRelays.get(env);
  if (relays) return relays;
  const relaySecrets = [env.PICTOCHAT_RELAY_SECRET, env.PICTOCHAT_COHORT_KEY];
  relays = {
    regular: createFeedbackRelay({
      enabled: env.PICTOCHAT_FEEDBACK_SUBMISSION === "true",
      siteUrl: env.CONVEX_SITE_URL,
      secret: env.PICTOCHAT_FEEDBACK_SECRET,
      otherSecrets: [...relaySecrets, env.PICTOCHAT_FEEDBACK_PREVIEW_SECRET, env.PICTOCHAT_FEEDBACK_PREVIEW_TRIGGER_SECRET],
    }),
    preview: createFeedbackRelay({
      enabled: env.PICTOCHAT_FEEDBACK_PREVIEW_PROBE === "true",
      siteUrl: env.CONVEX_SITE_URL,
      secret: env.PICTOCHAT_FEEDBACK_PREVIEW_SECRET,
      previewTrigger: env.PICTOCHAT_FEEDBACK_PREVIEW_TRIGGER_SECRET,
      otherSecrets: [...relaySecrets, env.PICTOCHAT_FEEDBACK_SECRET],
      preview: true,
    }),
  };
  feedbackRelays.set(env, relays);
  return relays;
}

function json(data: unknown, status = 200, allow?: string) {
  const headers = new Headers({
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  if (allow) headers.set("Allow", allow);
  return Response.json(data, { status, headers });
}

export function allowOrigin(request: Request, url: URL, env: Pick<RelayEnvironment, "RELAY_CANONICAL_ORIGIN" | "ALLOWED_ORIGINS">) {
  const origin = request.headers.get("Origin");
  if (!origin) return false;
  if (env.RELAY_CANONICAL_ORIGIN) return origin === env.RELAY_CANONICAL_ORIGIN && url.origin === origin;
  return origin === url.origin || (env.ALLOWED_ORIGINS?.split(",").some((entry) => entry.trim() === origin) ?? false);
}

async function privateRelay(request: Request, url: URL, env: RelayEnvironment) {
  const diagnostic = url.pathname === "/__relay/diagnostics";
  if (diagnostic && (env.RELAY_DIAGNOSTICS !== "true" || !localHost.has(url.hostname))) {
    return json({ error: "not found" }, 404);
  }
  if (request.method !== "GET") return json({ error: "method not allowed" }, 405, "GET");
  if (!diagnostic) {
    if (!allowOrigin(request, url, env)) return json({ error: "forbidden origin" }, 403);
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return json({ error: "websocket upgrade required" }, 426);
    }
  }
  const roomId = url.searchParams.get("room");
  const device = url.searchParams.get("device");
  if (!validSessionCode(roomId) || (device !== null && !DEVICE_ID.test(device))) {
    return json({ error: "invalid room request" }, 400);
  }
  if (!diagnostic) {
    // The edge supplies this header. A missing local value shares a bounded bucket.
    const ip = request.headers.get("CF-Connecting-IP") ?? "no-edge-address";
    const ipLimit = env.RELAY_IP_LIMIT.limit({ key: ip });
    const deviceLimit = device ? env.RELAY_DEVICE_LIMIT.limit({ key: device }) : undefined;
    const [network, browser] = await Promise.all([ipLimit, deviceLimit]);
    if (!network.success || browser?.success === false) return json({ error: "try again shortly" }, 429);
  }

  // Keep the invitation in a checked internal header. It is omitted from the
  // Durable Object request URL and never forms an application log field.
  const forwarded = new Headers(request.headers);
  forwarded.set(PRIVATE_ROOM_HEADER, roomId);
  forwarded.delete("X-PictoChat-Device");
  forwarded.delete("CF-Connecting-IP");
  url.search = "";
  const room = env.PRIVATE_ROOMS.get(env.PRIVATE_ROOMS.idFromName(roomId));
  return room.fetch(new Request(url, { headers: forwarded }));
}

const PUBLIC_METHODS = new Map([
  ["/api/public-rooms", "GET"],
  ["/api/public-rooms/delete", "POST"],
  ["/api/public-rooms/appeal", "POST"],
  ["/api/public-rooms/operator", "POST"],
  ["/ws/public", "GET"],
]);

async function routePublic(request: Request, url: URL, env: RelayEnvironment) {
  const path = url.pathname;
  const discovery = path === "/api/public-rooms";
  const socket = path === "/ws/public";
  const erasure = path === "/api/public-rooms/delete";
  const operator = path === "/api/public-rooms/operator";
  const active = env.PICTOCHAT_PUBLIC_RELAY === "true" && env.PUBLIC_ROOMS;
  if (socket && !active) return json({ error: "not found" }, 404);

  const method = PUBLIC_METHODS.get(path)!;
  if (request.method !== method) return json(erasure ? { outcome: "unconfirmed" } : { error: "method not allowed" }, 405, method);
  if (!discovery && (!operator || request.headers.has("Origin")) && !allowOrigin(request, url, env)) {
    return json(erasure ? { outcome: "unconfirmed" } : { error: "forbidden origin" }, 403);
  }
  if (socket && request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return json({ error: "websocket upgrade required" }, 426);
  const length = request.headers.get("Content-Length");
  if (erasure && (request.headers.has("Transfer-Encoding") || length !== null && length !== "0")) {
    return json({ outcome: "unconfirmed" }, 400);
  }
  if (discovery && !active) return json({ rooms: [] }, 404);
  if (erasure && (!env.PUBLIC_ROOMS || !env.PICTOCHAT_PUBLIC_CONVEX_SITE_URL)) return json({ outcome: "unconfirmed" }, 503);
  if (!env.PUBLIC_ROOMS || !active && !erasure && path !== "/api/public-rooms/appeal") return json({ error: "not found" }, 404);

  if (!operator && env.PUBLIC_IP_LIMIT) {
    const result = await env.PUBLIC_IP_LIMIT.limit({ key: publicNetwork(request) });
    if (!result.success) return json(erasure ? { outcome: "unconfirmed" } : { error: "rate_limited" }, 429);
  }
  url.search = "";
  return env.PUBLIC_ROOMS.getByName("public-v1").fetch(new Request(url, request));
}

export default {
  scheduled(_controller, env, ctx) {
    ctx.waitUntil(runScheduledHealth(env));
    ctx.waitUntil(drainPublicAlerts(env).catch(() => console.error("Public moderation alert retry failed")));
  },
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === DIAGNOSTIC_REPORT_PATH) return receiveDiagnosticReport(request, url, env);
    if (url.pathname === ANALYTICS_PATH) return webAnalyticsDocument(request, env.ASSETS, env.RELAY_CANONICAL_ORIGIN);
    if (url.pathname === "/ws" || url.pathname === "/__relay/diagnostics") return privateRelay(request, url, env);
    if (url.pathname === "/health") return json({ ok: true, relay: "durable-object" });
    if (url.pathname.startsWith("/assets/console-")) return serveMesh(request, env.ASSETS);
    if (PUBLIC_METHODS.has(url.pathname)) return routePublic(request, url, env);
    const previewFeedback = url.pathname === PREVIEW_FEEDBACK_PREPARE || url.pathname === PREVIEW_FEEDBACK_SUBMIT;
    if (previewFeedback || url.pathname === FEEDBACK_PREPARE || url.pathname === FEEDBACK_SUBMIT) {
      if (request.method !== "POST") return json({ status: "invalid" }, 405, "POST");
      if (!allowOrigin(request, url, env)) return json({ status: "invalid" }, 403);
      const relays = feedbackRelaysFor(env);
      const network = networkBucket(request.headers.get("CF-Connecting-IP") ?? "");
      return (previewFeedback ? relays.preview : relays.regular)(request, url.pathname.endsWith("/prepare"), network);
    }
    if (url.pathname.startsWith("/api/")) return json({ error: "not found" }, 404);
    const asset = await env.ASSETS.fetch(request);
    if (asset.status !== 404) return asset;
    const staticPath = /^\/(?:[._]|(?:assets|console-posters|cores|icons|legal|licenses|social)\/|(?:service-worker\.js|app\.webmanifest)$)/.test(url.pathname);
    if (!staticPath && (request.method === "GET" || request.method === "HEAD")) {
      // Invitation links can use a page path. Keep the browser's address while
      // serving the app, and never serve HTML for a missing versioned asset.
      return env.ASSETS.fetch(new Request(new URL("/", url), { method: request.method, headers: request.headers }));
    }
    const headers = new Headers(asset.headers);
    headers.set("Cache-Control", "no-store");
    return new Response(asset.body, { status: 404, headers });
  },
} satisfies ExportedHandler<RelayEnvironment>;
