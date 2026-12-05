import { timingSafeEqual } from "node:crypto";
import { networkBucket, normalizeIp } from "../../server/src/ip";
import { HEX_SECRET, RelayError, callPublicBackend, type Backend } from "../../shared/relay/publicProtocol";

export interface PublicBindings {
  DUALSCREEN_PUBLIC_RELAY?: string;
  DUALSCREEN_PUBLIC_CONVEX_SITE_URL?: string;
  RELAY_SECRET?: string;
  COHORT_KEY?: string;
  DUALSCREEN_TURNSTILE_SITE_KEY?: string;
  DUALSCREEN_TURNSTILE_SECRET_KEY?: string;
  DUALSCREEN_PUBLIC_OPERATOR_SECRET?: string;
  OPERATOR_ALERT_EMAIL?: string;
  PUBLIC_MODERATION_EMAIL?: SendEmail;
}

const TURNSTILE_HOST = "https://challenges.cloudflare.com";
const TEST_SITE_KEY = "1x00000000000000000000AA";
const TEST_SECRET = "1x0000000000000000000000000000000AA";
const TEST_TOKEN = "public-browser-fixture";
const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"]);
const KEY = /^[a-zA-Z0-9_-]{16,100}$/;
const encoder = new TextEncoder();

export function publicServices(env: PublicBindings) {
  const site = URL.parse(env.DUALSCREEN_PUBLIC_CONVEX_SITE_URL ?? "");
  const relaySecret = env.RELAY_SECRET ?? "";
  const cohortKey = env.COHORT_KEY ?? "";
  const siteKey = env.DUALSCREEN_TURNSTILE_SITE_KEY ?? "";
  const turnstileSecret = env.DUALSCREEN_TURNSTILE_SECRET_KEY ?? "";
  const operatorSecret = env.DUALSCREEN_PUBLIC_OPERATOR_SECRET ?? "";
  const secrets = [relaySecret, cohortKey, operatorSecret];
  if (!site || site.pathname !== "/" || site.username || site.password || site.search || site.hash ||
      !(site.protocol === "https:" || site.protocol === "http:" && LOOPBACK.has(site.hostname)) ||
      !secrets.every((secret) => HEX_SECRET.test(secret)) || new Set(secrets).size !== secrets.length) return;

  return {
    siteKey,
    ready: KEY.test(siteKey) && KEY.test(turnstileSecret),
    local: LOOPBACK.has(site.hostname),
    operator(request: Request) {
      const supplied = bearer(request);
      return !!supplied && timingSafeEqual(encoder.encode(supplied), encoder.encode(operatorSecret));
    },
    call<T extends keyof Backend>(operation: T, input: Backend[T]["args"]) {
      return callPublicBackend(site, relaySecret, operation, input);
    },
    async hash(value: string) {
      const key = await crypto.subtle.importKey("raw", encoder.encode(cohortKey), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
      return new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(value)));
    },
    async verify(token: string, hostname: string) {
      // The fixture token only works with the test key pair and both services on loopback.
      if (siteKey === TEST_SITE_KEY || turnstileSecret === TEST_SECRET) {
        return siteKey === TEST_SITE_KEY && turnstileSecret === TEST_SECRET &&
          LOOPBACK.has(site.hostname) && LOOPBACK.has(hostname) && token === TEST_TOKEN;
      }
      try {
        const response = await fetch(TURNSTILE_HOST + "/turnstile/v0/siteverify", {
          method: "POST",
          body: new URLSearchParams({ secret: turnstileSecret, response: token }),
          signal: AbortSignal.timeout(2_500),
          redirect: "manual",
        });
        if (!response.ok) return false;
        const result = await response.json<{ success?: boolean; hostname?: string; action?: string }>();
        return result.success === true && result.hostname === hostname && result.action === "public_join";
      } catch {
        return false;
      }
    },
  };
}

export function hex(bytes: Uint8Array) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function publicNetwork(request: Request) {
  return networkBucket(normalizeIp(request.headers.get("CF-Connecting-IP") ?? ""));
}

export function bearer(request: Request) {
  const header = request.headers.get("Authorization") ?? "";
  const secret = header.startsWith("Bearer ") ? header.slice(7) : "";
  return HEX_SECRET.test(secret) ? secret : undefined;
}

export function publicError(error: unknown) {
  return error instanceof RelayError ? error.code : "unavailable";
}

export async function drainPublicAlerts(env: PublicBindings) {
  const services = publicServices(env);
  const recipient = env.OPERATOR_ALERT_EMAIL?.trim();
  if (env.DUALSCREEN_PUBLIC_RELAY !== "true" || !env.PUBLIC_MODERATION_EMAIL || !recipient || !services) return;
  const lease = crypto.randomUUID();
  const alert = await services.call("alerts", { lease });
  if (!alert) return;
  const urgent = alert.kind === "child_safety";
  await env.PUBLIC_MODERATION_EMAIL.send({
    to: recipient,
    from: "moderation@dualscreen.space",
    subject: urgent ? "DualScreen Space child safety escalation" : "DualScreen Space moderation digest",
    text: `${alert.count} moderation item(s) need review in the protected Convex owner queue.`,
  });
  await services.call("ack-alert", { lease, ids: alert.ids });
}
