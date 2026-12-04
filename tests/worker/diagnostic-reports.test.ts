import { env, exports } from "cloudflare:workers";
import { expect, test, vi } from "vitest";
import { DIAGNOSTIC_REPORT_PATH } from "../../shared/src/diagnosticReport";
import worker from "../../worker/src/index";

const origin = "https://dualscreen.space";
const build = "12345678-1234-4123-8123-123456789abc";
const report = { category: "runtime", browser: "Safari", model: "dsi", preset: "low", stack: [{ group: "app", line: 123, column: 456 }] };

function request(body: unknown = report, overrides: RequestInit = {}, host = origin) {
  return new Request(host + DIAGNOSTIC_REPORT_PATH, { method: "POST", body: JSON.stringify(body), headers: {
    "Content-Type": "application/json", Origin: origin, "Sec-Fetch-Site": "same-origin", "CF-Connecting-IP": "192.0.2.123",
    Referer: `${origin}/?s=PRIVATE`, Cookie: "PRIVATE-COOKIE=1",
  }, ...overrides });
}

function bindings() {
  const put = vi.fn().mockResolvedValue(undefined);
  const limit = vi.fn().mockResolvedValue({ success: true });
  return { put, limit, configured: { ...env, RELAY_CANONICAL_ORIGIN: origin, DIAGNOSTIC_REPORTS: { put },
    DIAGNOSTIC_RATE_LIMIT: { limit }, DIAGNOSTIC_BUILD: { id: build } } };
}

test("collects only on the configured HTTPS tenant and uses the Worker build and a 30-day TTL", async () => {
  const { put, limit, configured } = bindings();
  expect((await exports.default.fetch(request())).status).toBe(404);
  expect((await worker.fetch(request(report, {}, "https://other.example"), configured)).status).toBe(403);
  expect((await worker.fetch(request(report, { headers: { "Content-Type": "application/json", Origin: "https://other.example" } }), configured)).status).toBe(403);
  expect((await worker.fetch(request(report, { headers: { "Content-Type": "application/json", Origin: origin, "Sec-Fetch-Site": "cross-site" } }), configured)).status).toBe(403);
  expect((await worker.fetch(request(report, { headers: { "Content-Type": "application/json" } }), configured)).status).toBe(403);
  expect((await worker.fetch(new Request(origin + DIAGNOSTIC_REPORT_PATH), configured)).status).toBe(405);
  expect((await worker.fetch(request(), { ...configured, DIAGNOSTIC_BUILD: { id: "PRIVATE" } })).status).toBe(404);
  expect(limit).not.toHaveBeenCalled();
  expect(put).not.toHaveBeenCalled();

  const delivered = await worker.fetch(request(), configured);
  expect(delivered.status).toBe(204);
  expect(delivered.headers.get("Cache-Control")).toBe("no-store");
  expect(limit).toHaveBeenCalledExactlyOnceWith({ key: "app-diagnostic-report" });
  expect(put).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^[\da-f-]{36}$/),
    JSON.stringify({ ...report, message: "An app error interrupted the page.", build }), { expirationTtl: 2_592_000 });
});

test("raw symptoms, URLs, user data and forged metadata never enter the stored report", async () => {
  const { put, limit, configured } = bindings();
  for (const untrusted of [
    { ...report, message: "PRIVATE ROOM CODE; save.nds; stack at https://dualscreen.space/?s=PRIVATE" },
    { ...report, build }, { ...report, email: "PRIVATE@example.com" }, { ...report, category: "PRIVATE" },
    { ...report, stack: [{ ...report.stack[0], path: "file:///PRIVATE/game.nds" }] },
    { ...report, stack: [{ ...report.stack[0], group: "https://other.example/PRIVATE.js" }] },
    { ...report, stack: [{ ...report.stack[0], column: -1 }] },
  ]) expect((await worker.fetch(request(untrusted), configured)).status).toBe(400);
  expect((await worker.fetch(request(report, { body: " ".repeat(1025) + JSON.stringify(report) }), configured)).status).toBe(400);
  expect(put).not.toHaveBeenCalled();

  limit.mockResolvedValueOnce({ success: false });
  expect((await worker.fetch(request(), configured)).status).toBe(429);
  expect(put).not.toHaveBeenCalled();
  put.mockRejectedValueOnce(new Error("private storage error"));
  const storageError = await worker.fetch(request(), configured);
  expect(storageError.status).toBe(503);
  expect(await storageError.text()).toBe("");
});
