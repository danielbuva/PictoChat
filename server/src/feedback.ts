import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  FEEDBACK_CHALLENGE_LIFETIME, FEEDBACK_MAX_REQUEST, FEEDBACK_WAIT_MS, isFeedbackResult, parseFeedback,
} from "@pictochat/shared";
import { clientIp, networkBucket, type TrustProxy } from "./ip";
import { websocketOriginAllowed } from "./origin";

const SECRET = /^[a-f0-9]{64}$/;
const CHALLENGE = /^(\d{13})\.([a-f0-9]{32})\.([a-f0-9]{64})$/;
export const FEEDBACK_PREPARE = "/api/feedback/prepare";
export const FEEDBACK_SUBMIT = "/api/feedback";

function respond(res: ServerResponse, body: unknown, status = 200) {
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  }).end(JSON.stringify(body));
}

async function readRequest(req: IncomingMessage) {
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers["content-type"] ?? "")) return null;
  req.setTimeout(5_000, () => req.destroy());
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      size += (chunk as Buffer).length;
      if (size > FEEDBACK_MAX_REQUEST) {
        req.resume();
        return null;
      }
      chunks.push(chunk as Buffer);
    }
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks))) as unknown;
  } catch {
    return null;
  }
}

function config(env: NodeJS.ProcessEnv) {
  if (env.PICTOCHAT_FEEDBACK_SUBMISSION !== "true") return null;
  const secret = env.PICTOCHAT_FEEDBACK_SECRET;
  if (!secret || !SECRET.test(secret) || secret === env.PICTOCHAT_RELAY_SECRET || secret === env.PICTOCHAT_COHORT_KEY) return null;
  try {
    const site = new URL(env.CONVEX_SITE_URL ?? "");
    const local = site.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(site.hostname);
    if ((!local && site.protocol !== "https:") || site.pathname !== "/" || site.username || site.password || site.search || site.hash) return null;
    return { site, secret };
  } catch {
    return null;
  }
}

export function feedbackHandler(env: NodeJS.ProcessEnv, trustProxy: TrustProxy, origins: ReadonlySet<string>) {
  const configured = config(env);
  const digest = (secret: string, label: string, ...parts: string[]) => createHmac("sha256", secret)
    .update(JSON.stringify([label, ...parts])).digest("hex");
  let availabilityExpires = 0;
  let availabilityCheck: Promise<boolean> | undefined;

  async function call(path: "availability" | "submit", payload?: unknown) {
    const { site, secret } = configured!;
    const response = await fetch(new URL(`/feedback/${path}`, site), {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload ?? {}),
      redirect: "error",
      signal: AbortSignal.timeout(path === "availability" ? 2_500 : 12_000),
    });
    const value = await response.json();
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  }

  function available() {
    const now = Date.now();
    if (!availabilityCheck || availabilityExpires <= now) {
      availabilityExpires = now + 15_000;
      availabilityCheck = call("availability").then((value) => value?.available === true, () => false);
    }
    return availabilityCheck;
  }

  return async (req: IncomingMessage, res: ServerResponse, path: string) => {
    if (req.method !== "POST") {
      res.setHeader("Allow", "POST");
      respond(res, { status: "invalid" }, 405);
      return;
    }
    if (!req.headers.origin || !websocketOriginAllowed(req.headers.origin, req, origins, trustProxy)) {
      respond(res, { status: "invalid" }, 403);
      return;
    }
    if (!configured) {
      respond(res, path === FEEDBACK_PREPARE ? { available: false } : { status: "unavailable" }, 503);
      return;
    }
    const { secret } = configured;
    const network = networkBucket(clientIp(req, trustProxy));
    if (path === FEEDBACK_PREPARE) {
      if (!await available()) {
        respond(res, { available: false }, 503);
        return;
      }
      const issued = String(Date.now());
      const nonce = randomBytes(16).toString("hex");
      const signature = digest(secret, "feedback-challenge", issued, nonce, network);
      respond(res, { available: true, challenge: `${issued}.${nonce}.${signature}` });
      return;
    }

    try {
      const payload = await readRequest(req);
      if (!payload || typeof payload !== "object" || Array.isArray(payload) ||
          !Object.keys(payload).every((key) => ["challenge", "website", "report"].includes(key))) {
        respond(res, { status: "invalid" }, 400);
        return;
      }
      const { challenge, website, report: value } = payload as Record<string, unknown>;
      if (website !== "" || typeof challenge !== "string") {
        respond(res, { status: "invalid" }, 400);
        return;
      }
      const stamp = CHALLENGE.exec(challenge);
      if (!stamp) {
        respond(res, { status: "expired" }, 400);
        return;
      }
      const [, issued, nonce, signature] = stamp;
      const expected = digest(secret, "feedback-challenge", issued, nonce, network);
      const age = Date.now() - Number(issued);
      if (!timingSafeEqual(Buffer.from(signature, "hex"), Buffer.from(expected, "hex")) ||
          age < FEEDBACK_WAIT_MS || age > FEEDBACK_CHALLENGE_LIFETIME) {
        respond(res, { status: "expired" }, 400);
        return;
      }
      const report = parseFeedback(value);
      if (!report) {
        respond(res, { status: "invalid" }, 400);
        return;
      }
      // Convex receives one of 256 shared rate-limit buckets and never an address.
      const bucket = digest(secret, "feedback-quota", network).slice(0, 2);
      const result = await call("submit", { requestId: nonce, bucket, report });
      const status = isFeedbackResult(result?.status) ? result.status : "unavailable";
      respond(res, { status }, status === "rate_limited" ? 429 : status === "unavailable" ? 503 : 200);
    } catch {
      // The upstream may have received the request before the response was lost.
      respond(res, { status: "unconfirmed" }, 502);
    }
  };
}
