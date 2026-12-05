import { env, exports } from "cloudflare:workers";
import { createExecutionContext, createScheduledController, evictDurableObject, runInDurableObject, waitOnExecutionContext } from "cloudflare:test";
import { expect, test, vi } from "vitest";
import worker from "../../worker/src/index";
import { runScheduledHealth } from "../../worker/src/scheduledHealth";

const SITE = "https://dualscreen.space";
const OPERATOR_ALERT_EMAIL = "operator@example.test";
const ENTRY = "/assets/index-A1b2C3d4.js";
const html = (body: string) => new Response(body, { headers: { "Content-Type": "text/html; charset=utf-8" } });
const script = (source: string) => '<script type="module" src="' + source + '"></script>';

function fixture(overrides: { page?: () => Response; asset?: () => Response; relay?: () => Response } = {}) {
  const throttle = env.HEALTH_ALERTS.getByName(crypto.randomUUID());
  const send = vi.fn(async (_message: EmailMessageBuilder) => ({ messageId: "simulated" }));
  const HEALTH_ALERTS = { getByName: vi.fn(() => throttle) };
  const calls: URL[] = [];
  const request: typeof fetch = async (input, init) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    calls.push(url);
    expect(url.origin).toBe(SITE);
    expect(req.redirect).toBe("manual");
    if (url.pathname === "/") return overrides.page?.() ?? html(script(ENTRY));
    if (url.pathname === ENTRY) {
      return overrides.asset?.() ?? new Response("export {};", { headers: { "Content-Type": "text/javascript" } });
    }
    if (url.pathname === "/ws") {
      expect(url.searchParams.get("room")).toMatch(/^[a-f0-9]{16}$/);
      expect(req.headers.get("Origin")).toBe(SITE);
      expect(req.headers.get("Upgrade")).toBe("websocket");
      return overrides.relay?.() ?? exports.default.fetch(req);
    }
    throw new Error("Unexpected probe path");
  };
  return { calls, send, throttle, HEALTH_ALERTS, check: () => runScheduledHealth({ HEALTH_EMAIL: { send }, HEALTH_ALERTS, OPERATOR_ALERT_EMAIL }, request) };
}

test("uses an actual local private join and echoes a nonce without sending mail on success", async () => {
  const probe = fixture();
  await probe.check();
  expect(probe.calls.map((url) => url.pathname).sort()).toEqual(["/", ENTRY, "/ws"].sort());
  expect(probe.send).not.toHaveBeenCalled();
  expect(probe.HEALTH_ALERTS.getByName).not.toHaveBeenCalled();
});

test("ignores comment text, query strings, foreign origins and non-hashed modules", async () => {
  const probe = fixture({
    page: () => html([
      "<!-- " + script(ENTRY) + " -->",
      script("https://outside.example" + ENTRY),
      script("https://userinfo@dualscreen.space" + ENTRY),
      script(ENTRY + "?different-release"),
      script("/assets/index.js"),
    ].join("")),
  });
  await probe.check();
  expect(probe.calls.map((url) => url.pathname).sort()).toEqual(["/", "/ws"]);
  expect(probe.send).toHaveBeenCalledOnce();
  expect(probe.send).toHaveBeenCalledWith({
    from: "health@dualscreen.space",
    to: OPERATOR_ALERT_EMAIL,
    subject: "DualScreen Space health check failed",
    text: expect.stringContaining("Failed checks: hashed JavaScript asset"),
  });
});

test("treats a public page redirect as a failure without following it", async () => {
  const probe = fixture({ page: () => Response.redirect("https://outside.example/") });
  await probe.check();
  expect(probe.calls.map((url) => url.pathname).sort()).toEqual(["/", "/ws"]);
  expect(probe.send).toHaveBeenCalledOnce();
  expect(probe.send.mock.calls[0][0].text).toContain("Failed checks: public page");
});

test("limits page bytes before parsing the hashed entry", async () => {
  const probe = fixture({ page: () => html(script(ENTRY) + " ".repeat(64 * 1024)) });
  await probe.check();
  expect(probe.calls.map((url) => url.pathname).sort()).toEqual(["/", "/ws"]);
  expect(probe.send.mock.calls[0][0].text).toContain("Failed checks: public page");
});

test("rejects an HTML fallback even when the hashed asset returns 200", async () => {
  const probe = fixture({ asset: () => html("<h1>Not a release asset</h1>") });
  await probe.check();
  expect(probe.send).toHaveBeenCalledOnce();
  expect(probe.send.mock.calls[0][0].text).toContain("Failed checks: hashed JavaScript asset");
});

test("coalesces failures across overlapping check runs and hibernation within the cooldown", async () => {
  const probe = fixture({ page: () => new Response(null, { status: 503 }), relay: () => new Response(null, { status: 503 }) });
  await Promise.all([probe.check(), probe.check()]);
  await evictDurableObject(probe.throttle);
  await probe.check();
  expect(probe.send).toHaveBeenCalledOnce();
  expect(probe.send.mock.calls[0][0].text).toContain("Failed checks: public page, private WebSocket");

  await runInDurableObject(probe.throttle, async (_instance, state) => {
    await state.storage.put("last-attempt", Date.now() - 6 * 60 * 60_000 - 1);
  });
  await probe.check();
  expect(probe.send).toHaveBeenCalledTimes(2);
});

test("requires the pong to echo the nonce after the private join", async () => {
  const probe = fixture({
    relay() {
      const pair = new WebSocketPair();
      const server = pair[1];
      const member = { id: "fixture-member" };
      server.accept();
      server.addEventListener("message", ({ data }) => {
        const frame = JSON.parse(String(data));
        if (frame.t === "hello") server.send(JSON.stringify({ t: "welcome", room: null, you: member }));
        if (frame.t === "join") server.send(JSON.stringify({ t: "joined", room: 0, members: [member] }));
        if (frame.t === "ping") server.send(JSON.stringify({ t: "pong", n: frame.n + 1 }));
      });
      return new Response(null, { status: 101, webSocket: pair[0] });
    },
  });
  await probe.check();
  expect(probe.send).toHaveBeenCalledOnce();
  expect(probe.send.mock.calls[0][0].text).toContain("Failed checks: private WebSocket");
});

test("closes a silent socket on the deadline and reports the failed relay", async () => {
  let server: WebSocket | undefined;
  const probe = fixture({
    relay() {
      const pair = new WebSocketPair();
      server = pair[1];
      server.accept();
      return new Response(null, { status: 101, webSocket: pair[0] });
    },
  });
  await probe.check();
  expect(probe.send).toHaveBeenCalledOnce();
  expect(probe.send.mock.calls[0][0].text).toContain("Failed checks: private WebSocket");
  await expect.poll(() => server?.readyState).toBe(WebSocket.CLOSED);
}, 10_000);

test("does not retry an ambiguous email failure within the cooldown", async () => {
  const probe = fixture({ page: () => new Response(null, { status: 503 }) });
  probe.send.mockRejectedValueOnce(new Error("Ambiguous delivery"));
  await expect(probe.check()).rejects.toThrow("Scheduled health alert email failed");
  await probe.check();
  expect(probe.send).toHaveBeenCalledOnce();
});

test("the scheduled handler makes no probe when the local email binding is absent", async () => {
  const fetch = vi.spyOn(globalThis, "fetch");
  try {
    const ctx = createExecutionContext();
    worker.scheduled(createScheduledController(), env, ctx);
    await waitOnExecutionContext(ctx);
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    fetch.mockRestore();
  }
});
