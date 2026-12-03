import type { IncomingMessage } from "node:http";
import type { TrustProxy } from "./ip";

export function isHttpHost(host: string | undefined): host is string {
  return host !== undefined && /^(?:[\da-z.-]+|\[[\da-f:.]+\])(?::\d{1,5})?$/i.test(host);
}

export function parseOriginAllowlist(value: string | undefined): ReadonlySet<string> {
  const entries = (value ?? "").split(",").map((entry) => entry.trim()).filter(Boolean);
  return new Set(entries.map((entry) => {
    const url = new URL(entry);
    if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password || url.pathname !== "/" || url.search || url.hash) {
      throw new Error("ALLOWED_ORIGINS must contain only HTTP or HTTPS origins");
    }
    return url.origin;
  }));
}

type OriginRequest = Pick<IncomingMessage, "headers"> & { socket: IncomingMessage["socket"] & { encrypted?: boolean } };

export function websocketOriginAllowed(
  origin: string | undefined,
  request: OriginRequest,
  allowlist: ReadonlySet<string>,
  trust: TrustProxy,
) {
  if (allowlist.size) return origin !== undefined && allowlist.has(origin);
  // Native clients have no browser origin. They still use invite codes and the normal limits.
  if (origin === undefined) return true;
  const { host } = request.headers;
  if (!isHttpHost(host)) return false;

  const forwarded = trust === "fly" ? request.headers["fly-forwarded-proto"]
    : typeof trust === "number" ? request.headers["x-forwarded-proto"] : undefined;
  const protocol = forwarded === "http" || forwarded === "https" ? forwarded : request.socket.encrypted ? "https" : "http";
  try {
    return origin === new URL(`${protocol}://${host}`).origin;
  } catch {
    return false;
  }
}
