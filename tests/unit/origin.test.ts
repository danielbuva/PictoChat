import type { IncomingHttpHeaders } from "node:http";
import { Socket } from "node:net";
import { expect, it } from "vitest";
import { parseOriginAllowlist, websocketOriginAllowed } from "../../server/src/origin";

const noAllowlist = parseOriginAllowlist(undefined);
const request = (headers: IncomingHttpHeaders, encrypted = false) => ({
  headers, socket: Object.assign(new Socket(), { encrypted }),
});

it.each([
  ["http://localhost:5173", true],
  ["http://localhost:8787", false],
  ["https://localhost:5173", false],
  ["http://somewhere.example", false],
  ["null", false],
  [undefined, true],
])("applies the direct same-origin policy to %s", (origin, allowed) => {
  expect(websocketOriginAllowed(origin, request({ host: "localhost:5173" }), noAllowlist, "none")).toBe(allowed);
});

it("normalizes an HTTP host's default port and rejects a malformed host", () => {
  expect(websocketOriginAllowed("https://console.example", request({ host: "console.example:443" }, true), noAllowlist, "none")).toBe(true);
  expect(websocketOriginAllowed("http://console.example", request({ host: "console.example:99999" }), noAllowlist, "none")).toBe(false);
});

it("uses the configured proxy's scheme and preserves the public host", () => {
  const headers = { host: "console.example", "x-forwarded-host": "elsewhere.example", "x-forwarded-proto": "http", "fly-forwarded-proto": "https" };
  expect(websocketOriginAllowed("https://console.example", request(headers), noAllowlist, "fly")).toBe(true);
  expect(websocketOriginAllowed("http://console.example", request(headers), noAllowlist, "fly")).toBe(false);
  expect(websocketOriginAllowed("https://elsewhere.example", request(headers), noAllowlist, "fly")).toBe(false);
  const proxy = request({ ...headers, "x-forwarded-proto": "https" });
  expect(websocketOriginAllowed("https://console.example", proxy, noAllowlist, 1)).toBe(true);
  expect(websocketOriginAllowed("https://console.example", proxy, noAllowlist, "none")).toBe(false);
});

it("requires a listed origin when a dedicated relay is configured", () => {
  const listed = parseOriginAllowlist("https://Console.example:443/, http://localhost:5173");
  const req = request({ host: "relay.example" });
  expect(websocketOriginAllowed("https://console.example", req, listed, "none")).toBe(true);
  expect(websocketOriginAllowed("http://localhost:5173", req, listed, "none")).toBe(true);
  expect(websocketOriginAllowed("http://relay.example", req, listed, "none")).toBe(false);
  expect(websocketOriginAllowed(undefined, req, listed, "none")).toBe(false);
  expect(() => parseOriginAllowlist("https://console.example/path")).toThrow();
});
