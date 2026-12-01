import type { IncomingMessage } from "node:http";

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

export function clientIp(
  req: Pick<IncomingMessage, "headers"> & { socket: { remoteAddress?: string } },
  trust: TrustProxy,
): string {
  const peer = normalizeIp(req.socket.remoteAddress ?? "?");
  if (trust === "fly") {
    const h = req.headers["fly-client-ip"];
    const v = Array.isArray(h) ? h[0] : h;
    return v ? normalizeIp(v) : peer;
  }
  if (typeof trust === "number") {
    const h = req.headers["x-forwarded-for"];
    const raw = Array.isArray(h) ? h.join(",") : h;
    if (!raw) return peer;
    const hops = raw.split(",").map((x) => x.trim()).filter(Boolean);
    const v = hops[hops.length - trust];
    return v ? normalizeIp(v) : peer;
  }
  return peer;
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
