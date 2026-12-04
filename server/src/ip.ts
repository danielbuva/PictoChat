import type { IncomingMessage } from "node:http";
import { isIP } from "node:net";

/**
 * Which proxy headers to believe when working out a client's IP.
 *  - "none" (default): the TCP peer address only. Headers are ignored, since
 *    anyone can send them.
 *  - "fly": Fly.io's `Fly-Client-IP`, set by its edge proxy.
 *  - a number N >= 1: there are N trusted reverse proxies in front of us; use the
 *    N-th address from the right of `X-Forwarded-For`.
 */
export type TrustProxy = "none" | "fly" | number;

export function parseTrustProxy(v: string | undefined): TrustProxy {
  if (!v || v === "0" || v === "false" || v === "none") return "none";
  if (v === "fly") return "fly";
  if (v === "true") return 1;
  const n = Number(v);
  return Number.isInteger(n) && n > 0 && n < 10 ? n : "none";
}

export function normalizeIp(ip: string): string {
  const s = ip.trim().toLowerCase();
  return s.startsWith("::ffff:") && s.includes(".") ? s.slice(7) : s;
}

export function isLoopback(ip: string): boolean {
  const s = normalizeIp(ip);
  return s === "::1" || s.startsWith("127.");
}

type ClientRequest = Pick<IncomingMessage, "headers"> & { socket: { remoteAddress?: string } };

function forwardedIp(req: ClientRequest, trust: TrustProxy) {
  if (trust === "fly") {
    const h = req.headers["fly-client-ip"];
    const v = Array.isArray(h) ? h[0] : h;
    return v ? normalizeIp(v) : undefined;
  }
  if (typeof trust === "number") {
    const h = req.headers["x-forwarded-for"];
    const raw = Array.isArray(h) ? h.join(",") : h;
    if (!raw) return undefined;
    const hops = raw.split(",").map((x) => x.trim()).filter(Boolean);
    const v = hops[hops.length - trust];
    return v ? normalizeIp(v) : undefined;
  }
}

export function clientIp(req: ClientRequest, trust: TrustProxy) {
  return forwardedIp(req, trust) ?? normalizeIp(req.socket.remoteAddress ?? "?");
}

export function clientNetworkBucket(req: ClientRequest, trust: TrustProxy) {
  const forwarded = forwardedIp(req, trust);
  const bucket = networkBucket(forwarded ?? normalizeIp(req.socket.remoteAddress ?? "?"));
  return { bucket, known: bucket !== "unknown" && (trust === "none" || forwarded !== undefined) };
}

export function networkBucket(ip: string) {
  if (isIP(ip) === 4) return ip;
  if (isIP(ip) !== 6) return "unknown";
  const normalized = new URL(`http://[${ip.split("%")[0]}]`).hostname.slice(1, -1);
  const [prefix, suffix] = normalized.split("::");
  const groups = prefix ? prefix.split(":") : [];
  if (suffix !== undefined) {
    const tail = suffix ? suffix.split(":") : [];
    groups.push(...Array<string>(8 - groups.length - tail.length).fill("0"), ...tail);
  }
  return groups.slice(0, 4).join(":") + "/64";
}

/** Counts open connections per IP; loopback is exempt (local dev / same-host proxy). */
export class IpLimiter {
  private counts = new Map<string, number>();
  constructor(private max: number) {}
  acquire(ip: string): boolean {
    if (isLoopback(ip)) return true;
    const n = (this.counts.get(ip) ?? 0) + 1;
    if (n > this.max) return false;
    this.counts.set(ip, n);
    return true;
  }
  release(ip: string) {
    if (isLoopback(ip)) return;
    const n = (this.counts.get(ip) ?? 1) - 1;
    if (n <= 0) this.counts.delete(ip);
    else this.counts.set(ip, n);
  }
  size() {
    return this.counts.size;
  }
}
