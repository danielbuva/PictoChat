import { DurableObject } from "cloudflare:workers";
import { PROTOCOL_VERSION, type ClientMsg, type ServerMsg } from "@dualscreen/shared";

const SITE = "https://dualscreen.space";
const FROM = "health@dualscreen.space";
const PROBE_TIMEOUT_MS = 5_000;
const MAX_HTML_BYTES = 64 * 1024;
const ALERT_COOLDOWN_MS = 6 * 60 * 60_000;
const ENTRY_PATH = /^\/assets\/index-[A-Za-z0-9_-]{8,32}\.js$/;
const JAVASCRIPT_TYPES = new Set(["text/javascript", "application/javascript", "text/ecmascript", "application/ecmascript"]);

type SiteFailure = "public page" | "hashed JavaScript asset";

export class HealthAlert extends DurableObject {
  async claim() {
    const now = Date.now();
    return this.ctx.storage.transaction(async (storage) => {
      const previous = await storage.get<number>("last-attempt");
      if (previous !== undefined && now - previous < ALERT_COOLDOWN_MS) return false;
      // Reserve before sending so retries or overlapping ticks cannot duplicate mail.
      await storage.put("last-attempt", now);
      return true;
    });
  }
}

export interface HealthEnvironment {
  OPERATOR_ALERT_EMAIL?: string;
  HEALTH_EMAIL?: SendEmail;
  HEALTH_ALERTS?: Pick<DurableObjectNamespace<HealthAlert>, "getByName">;
}

function mediaType(response: Response) {
  return response.headers.get("Content-Type")?.split(";", 1)[0].trim().toLowerCase();
}

function get(request: typeof fetch, url: string | URL, headers?: HeadersInit, signal = AbortSignal.timeout(PROBE_TIMEOUT_MS)) {
  return request(url, { headers, redirect: "manual", signal });
}

async function readEntry(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Empty page");
  const content = new Uint8Array(MAX_HTML_BYTES);
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (bytes + value.byteLength > MAX_HTML_BYTES) throw new Error("Page exceeds the probe limit");
      content.set(value, bytes);
      bytes += value.byteLength;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  if (!bytes) throw new Error("Empty page");

  let entry: URL | undefined;
  const html = new HTMLRewriter().on('script[type="module"][src]', {
    element(element) {
      if (entry) return;
      const source = element.getAttribute("src");
      if (!source) return;
      const url = URL.parse(source, SITE);
      if (url && url.origin === SITE && !url.username && !url.password && !url.search && !url.hash &&
          ENTRY_PATH.test(url.pathname)) entry = url;
    },
  }).transform(new Response(content.subarray(0, bytes), { headers: { "Content-Type": "text/html; charset=utf-8" } }));
  await html.text();
  return entry;
}

async function checkSite(request: typeof fetch): Promise<SiteFailure | undefined> {
  let asset: URL | undefined;
  try {
    const response = await get(request, SITE + "/", { Accept: "text/html" });
    if (response.status !== 200 || mediaType(response) !== "text/html") {
      await response.body?.cancel();
      return "public page";
    }
    asset = await readEntry(response);
  } catch {
    return "public page";
  }

  if (!asset) return "hashed JavaScript asset";
  try {
    const response = await get(request, asset, { Accept: "text/javascript" });
    const reader = response.body?.getReader();
    if (!reader) return "hashed JavaScript asset";
    try {
      if (response.status !== 200 || !JAVASCRIPT_TYPES.has(mediaType(response) ?? "") ||
          !(await reader.read()).value?.byteLength) return "hashed JavaScript asset";
    } finally {
      await reader.cancel().catch(() => {});
    }
  } catch {
    return "hashed JavaScript asset";
  }
}

function echo(socket: WebSocket, invitation: string, signal: AbortSignal): Promise<boolean> {
  const nonce = crypto.getRandomValues(new Uint32Array(1))[0];
  let member: string | undefined;
  let joined = false;
  const send = (frame: ClientMsg) => socket.send(JSON.stringify(frame));

  return new Promise((resolve) => {
    const finish = (ok: boolean) => {
      socket.removeEventListener("message", onMessage);
      socket.removeEventListener("close", failed);
      socket.removeEventListener("error", failed);
      signal.removeEventListener("abort", failed);
      resolve(ok);
    };
    const failed = () => finish(false);
    const onMessage = (event: MessageEvent) => {
      if (typeof event.data !== "string" || event.data.length > 4096) return failed();
      try {
        const frame = JSON.parse(event.data) as ServerMsg;
        if (frame.t === "error" || frame.t === "full") return failed();
        if (frame.t === "welcome" && !member && frame.room === null && typeof frame.you?.id === "string" && frame.you.id) {
          member = frame.you.id;
          send({ t: "join", room: 0 });
        } else if (frame.t === "joined" && member && !joined && frame.room === 0 &&
                   frame.members.some(({ id }) => id === member)) {
          joined = true;
          send({ t: "ping", n: nonce });
        } else if (frame.t === "pong" && joined) {
          finish(frame.n === nonce);
        }
      } catch {
        failed();
      }
    };

    if (signal.aborted) return failed();
    socket.addEventListener("message", onMessage);
    socket.addEventListener("close", failed);
    socket.addEventListener("error", failed);
    signal.addEventListener("abort", failed, { once: true });
    try {
      send({ t: "hello", v: PROTOCOL_VERSION, session: invitation, nickname: "Site check", color: 0 });
    } catch {
      failed();
    }
  });
}

async function checkPrivateRelay(request: typeof fetch): Promise<boolean> {
  const invitation = crypto.randomUUID().replaceAll("-", "").slice(0, 16);
  const url = new URL("/ws", SITE);
  url.searchParams.set("room", invitation);
  const signal = AbortSignal.timeout(PROBE_TIMEOUT_MS);
  try {
    const response = await get(request, url, { Origin: SITE, Upgrade: "websocket" }, signal);
    const socket = response.webSocket;
    if (response.status !== 101 || !socket) {
      await response.body?.cancel();
      return false;
    }
    socket.accept();
    try {
      return await echo(socket, invitation, signal);
    } finally {
      if (socket.readyState === WebSocket.OPEN) socket.close(1000, "Site check complete");
    }
  } catch {
    return false;
  }
}

export async function runScheduledHealth(env: HealthEnvironment, request: typeof fetch = fetch) {
  if (!env.HEALTH_EMAIL || !env.HEALTH_ALERTS) return;
  const recipient = env.OPERATOR_ALERT_EMAIL?.trim();
  if (!recipient) throw new Error("Scheduled health alert recipient is not configured");
  const [site, relay] = await Promise.all([checkSite(request), checkPrivateRelay(request)]);
  const failures = [site, relay ? undefined : "private WebSocket"].filter(Boolean);
  if (!failures.length) return;

  console.error("Scheduled health check failed", failures.join(", "));
  if (!await env.HEALTH_ALERTS.getByName("production").claim()) return;
  await env.HEALTH_EMAIL.send({
    from: FROM,
    to: recipient,
    subject: "DualScreen Space health check failed",
    text: SITE + "\nFailed checks: " + failures.join(", ") + "\nUTC: " + new Date().toISOString(),
  }).catch(() => { throw new Error("Scheduled health alert email failed"); });
}
