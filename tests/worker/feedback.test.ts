import { env, exports } from "cloudflare:workers";
import { afterEach, expect, test, vi } from "vitest";
import { FEEDBACK_WAIT_MS, PREVIEW_FEEDBACK_REPORT } from "../../shared/src/feedback";
import worker from "../../worker/src/index";

const origin = "https://pictochat.test";
const site = "https://convex-fixture.invalid";
const relaySecret = "a".repeat(64);
const previewSecret = "b".repeat(64);
const triggerSecret = "c".repeat(64);

function request(path: string, body: unknown = {}, bearer?: string, browserOrigin = origin) {
  return new Request(origin + path, { method: "POST", body: JSON.stringify(body), headers: {
    Origin: browserOrigin, Referer: `${origin}/?s=PRIVATE`, "CF-Connecting-IP": "2001:db8::1234",
    "Content-Type": "application/json", ...(bearer && { Authorization: `Bearer ${bearer}` }),
  } });
}

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

test("release and unconfigured production feedback close without contacting Convex", async () => {
  const outbound = vi.fn();
  vi.stubGlobal("fetch", outbound);
  expect((await exports.default.fetch(request("/api/feedback/prepare"))).status).toBe(503);
  expect((await worker.fetch(request("/api/feedback/prepare"), { ...env, PICTOCHAT_FEEDBACK_SUBMISSION: "true" })).status).toBe(503);
  expect((await exports.default.fetch(request("/api/feedback/preview/prepare", {}, triggerSecret))).status).toBe(404);
  expect(outbound).not.toHaveBeenCalled();
});

test("an authenticated preview sends the fixed probe through a separate Convex route", async () => {
  let time = Date.now();
  vi.spyOn(Date, "now").mockImplementation(() => time);
  const outbound = vi.fn<(url: URL, options: RequestInit) => Promise<Response>>()
    .mockResolvedValueOnce(Response.json({ available: true }))
    .mockResolvedValueOnce(Response.json({ status: "submitted", previewIssue: { number: 42, labelled: true, extra: "discard" } }));
  vi.stubGlobal("fetch", outbound);
  const configured = { ...env, CONVEX_SITE_URL: site, PICTOCHAT_FEEDBACK_PREVIEW_PROBE: "true",
    PICTOCHAT_FEEDBACK_PREVIEW_SECRET: previewSecret, PICTOCHAT_FEEDBACK_PREVIEW_TRIGGER_SECRET: triggerSecret };
  const prepare = "/api/feedback/preview/prepare";
  const submit = "/api/feedback/preview";
  expect((await worker.fetch(request(prepare, {}, previewSecret), configured)).status).toBe(404);
  expect((await worker.fetch(request(prepare, {}, triggerSecret, "https://elsewhere.test"), configured)).status).toBe(403);
  expect((await worker.fetch(request("/api/feedback/prepare"), configured)).status).toBe(503);
  expect(outbound).not.toHaveBeenCalled();
  const ready = await (await worker.fetch(request(prepare, {}, triggerSecret), configured)).json() as { challenge: string };
  const payload = { challenge: ready.challenge, website: "" };
  expect((await worker.fetch(request(submit, payload, triggerSecret), configured)).status).toBe(400);
  time += FEEDBACK_WAIT_MS;
  expect((await worker.fetch(request(submit, { ...payload, report: PREVIEW_FEEDBACK_REPORT }, triggerSecret), configured)).status).toBe(400);
  expect(await (await worker.fetch(request(submit, payload, triggerSecret), configured)).json()).toEqual({
    status: "submitted", previewIssue: { number: 42, labelled: true },
  });
  expect(outbound.mock.calls.map(([url]) => url.href)).toEqual([`${site}/feedback/preview/availability`, `${site}/feedback/preview/submit`]);
  const [, upstream] = outbound.mock.calls[1];
  expect(upstream.headers).toEqual({ Authorization: `Bearer ${previewSecret}`, "Content-Type": "application/json" });
  expect(JSON.parse(upstream.body as string)).toEqual({ requestId: expect.stringMatching(/^[a-f0-9]{32}$/),
    bucket: expect.stringMatching(/^[a-f0-9]{2}$/), report: PREVIEW_FEEDBACK_REPORT });
  expect(upstream.body).not.toContain("2001:db8");
  expect(upstream.body).not.toContain("PRIVATE");
});

test("configured production retains normal publishing and hides preview details", async () => {
  let time = Date.now();
  vi.spyOn(Date, "now").mockImplementation(() => time);
  const outbound = vi.fn<(url: URL, options: RequestInit) => Promise<Response>>()
    .mockResolvedValueOnce(Response.json({ available: true }))
    .mockResolvedValueOnce(Response.json({ status: "submitted", previewIssue: { number: 42, labelled: true } }));
  vi.stubGlobal("fetch", outbound);
  const configured = { ...env, CONVEX_SITE_URL: site, PICTOCHAT_FEEDBACK_SUBMISSION: "true", PICTOCHAT_FEEDBACK_SECRET: relaySecret };
  const { challenge } = await (await worker.fetch(request("/api/feedback/prepare"), configured)).json() as { challenge: string };
  time += FEEDBACK_WAIT_MS;
  const report = { category: "bug", description: "The settings panel overlaps the console.", acknowledgePublic: true };
  expect(await (await worker.fetch(request("/api/feedback", { challenge, website: "", report }), configured)).json()).toEqual({ status: "submitted" });
  expect(outbound.mock.calls.map(([url]) => url.href)).toEqual([`${site}/feedback/availability`, `${site}/feedback/submit`]);
});
