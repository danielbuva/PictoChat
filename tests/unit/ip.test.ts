import { describe, expect, it } from "vitest";
import { IpLimiter, clientIp, clientNetworkBucket, parseTrustProxy } from "../../server/src/ip";

const req = (remoteAddress: string, headers: Record<string, string> = {}) => ({ headers, socket: { remoteAddress } });

describe("clientIp", () => {
  it("ignores proxy headers unless trust is configured", () => {
    const r = req("203.0.113.9", { "x-forwarded-for": "1.1.1.1", "fly-client-ip": "2.2.2.2" });
    expect(clientIp(r, "none")).toBe("203.0.113.9");
  });
  it("uses Fly-Client-IP in fly mode", () => {
    expect(clientIp(req("fdaa::1", { "fly-client-ip": "2.2.2.2" }), "fly")).toBe("2.2.2.2");
    expect(clientIp(req("fdaa::1"), "fly")).toBe("fdaa::1");
  });
  it("takes the N-th hop from the right of X-Forwarded-For", () => {
    const r = req("10.0.0.1", { "x-forwarded-for": "6.6.6.6, 1.1.1.1, 10.0.0.2" });
    expect(clientIp(r, 1)).toBe("10.0.0.2");
    expect(clientIp(r, 2)).toBe("1.1.1.1");
    // A client-forged leftmost value is never chosen unless there are that many proxies.
    expect(clientIp(req("10.0.0.1", { "x-forwarded-for": "6.6.6.6" }), 2)).toBe("10.0.0.1");
  });
  it("normalises IPv4-mapped IPv6", () => {
    expect(clientIp(req("::ffff:198.51.100.4"), "none")).toBe("198.51.100.4");
  });
  it("parses TRUST_PROXY", () => {
    expect(parseTrustProxy(undefined)).toBe("none");
    expect(parseTrustProxy("fly")).toBe("fly");
    expect(parseTrustProxy("true")).toBe(1);
    expect(parseTrustProxy("2")).toBe(2);
    expect(parseTrustProxy("garbage")).toBe("none");
  });
});

describe("IpLimiter", () => {
  it("limits per IP and releases", () => {
    const l = new IpLimiter(2);
    expect(l.acquire("1.2.3.4")).toBe(true);
    expect(l.acquire("1.2.3.4")).toBe(true);
    expect(l.acquire("1.2.3.4")).toBe(false);
    expect(l.acquire("5.6.7.8")).toBe(true);
    l.release("1.2.3.4");
    expect(l.acquire("1.2.3.4")).toBe(true);
    l.release("1.2.3.4");
    l.release("1.2.3.4");
    l.release("5.6.7.8");
    expect(l.size()).toBe(0);
  });
  it("exempts loopback", () => {
    const l = new IpLimiter(1);
    for (let i = 0; i < 20; i++) expect(l.acquire("127.0.0.1")).toBe(true);
    expect(l.acquire("::1")).toBe(true);
    expect(l.size()).toBe(0);
  });
});

describe("clientNetworkBucket", () => {
  it("treats a direct socket address and valid trusted forwarding as known", () => {
    expect(clientNetworkBucket(req("203.0.113.7", { "x-forwarded-for": "192.0.2.5" }), "none"))
      .toEqual({ bucket: "203.0.113.7", known: true });
    expect(clientNetworkBucket(req("10.0.0.1", { "x-forwarded-for": "192.0.2.5, 10.0.0.2" }), 2))
      .toEqual({ bucket: "192.0.2.5", known: true });
  });

  it("keeps rate buckets available without treating proxy fallback or invalid data as cooldown evidence", () => {
    expect(clientNetworkBucket(req("10.0.0.1", { "x-forwarded-for": "192.0.2.5" }), 2))
      .toEqual({ bucket: "10.0.0.1", known: false });
    expect(clientNetworkBucket(req("10.0.0.1"), "fly")).toEqual({ bucket: "10.0.0.1", known: false });
    expect(clientNetworkBucket(req("10.0.0.1", { "fly-client-ip": "invalid" }), "fly"))
      .toEqual({ bucket: "unknown", known: false });
  });
});
