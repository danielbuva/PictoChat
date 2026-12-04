import { afterEach, expect, test, vi } from "vitest";
import { drainPublicAlerts, publicServices, type PublicBindings } from "../../worker/src/publicServices";

const base = {
  PICTOCHAT_PUBLIC_RELAY: "true",
  PICTOCHAT_PUBLIC_CONVEX_SITE_URL: "https://fixture.convex.site",
  PICTOCHAT_RELAY_SECRET: "a".repeat(64),
  PICTOCHAT_COHORT_KEY: "b".repeat(64),
  PICTOCHAT_PUBLIC_OPERATOR_SECRET: "c".repeat(64),
  PICTOCHAT_TURNSTILE_SITE_KEY: "test-public-site-key",
  PICTOCHAT_TURNSTILE_SECRET_KEY: "test-secret-turnstile-key",
};

afterEach(() => vi.unstubAllGlobals());

test("validates the Turnstile response hostname and action", async () => {
  const verify = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", verify);
  const services = publicServices(base)!;
  verify.mockResolvedValueOnce(Response.json({ success: true, hostname: "other.example", action: "public_join" }));
  verify.mockResolvedValueOnce(Response.json({ success: true, hostname: "dualscreen.space", action: "other" }));
  verify.mockResolvedValueOnce(Response.json({ success: true, hostname: "dualscreen.space", action: "public_join" }));
  expect(await services.verify("test-token", "dualscreen.space")).toBe(false);
  expect(await services.verify("test-token", "dualscreen.space")).toBe(false);
  expect(await services.verify("test-token", "dualscreen.space")).toBe(true);
  const [url, init] = verify.mock.calls[0];
  expect(url).toBe("https://challenges.cloudflare.com/turnstile/v0/siteverify");
  expect(init?.redirect).toBe("manual");
  expect((init?.body as URLSearchParams).get("response")).toBe("test-token");
});

test("acknowledges a child-safety escalation only after the email is accepted", async () => {
  const outbound = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", outbound);
  const send = vi.fn();
  const env = { ...base, PUBLIC_MODERATION_EMAIL: { send } } as PublicBindings;
  const alert = { kind: "child_safety", ids: ["syntheticcase1"], count: 1 };
  outbound.mockResolvedValueOnce(Response.json(alert));
  send.mockRejectedValueOnce(new Error("mail temporarily unavailable"));
  await expect(drainPublicAlerts(env)).rejects.toThrow("mail temporarily unavailable");
  expect(outbound).toHaveBeenCalledTimes(1);

  outbound.mockResolvedValueOnce(Response.json(alert)).mockResolvedValueOnce(Response.json(null));
  send.mockResolvedValueOnce(undefined);
  await drainPublicAlerts(env);
  const message = send.mock.calls[1][0];
  expect(message).toMatchObject({
    to: "privacy@dualscreen.space",
    from: "moderation@dualscreen.space",
    subject: "DualScreen Space child safety escalation",
  });
  expect(message.text).not.toContain(alert.ids[0]);
  const [claimUrl, claim] = outbound.mock.calls[1];
  const [ackUrl, ack] = outbound.mock.calls[2];
  expect(String(claimUrl)).toMatch(/\/alerts$/);
  expect(String(ackUrl)).toMatch(/\/ack-alert$/);
  expect(JSON.parse(String(ack?.body))).toEqual({ ...JSON.parse(String(claim?.body)), ids: alert.ids });
});
