import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import type { RequestListener } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Writable } from "node:stream";
import { finished } from "node:stream/promises";
import { brotliCompressSync, brotliDecompressSync, gunzipSync, gzipSync } from "node:zlib";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ request: undefined as RequestListener | undefined }));
vi.mock("node:http", () => ({
  createServer(request: RequestListener) {
    mocks.request = request;
    return { listen() {}, on() {} };
  },
}));
vi.mock("ws", () => ({
  WebSocketServer: class {
    clients = new Set();
    on() {}
  },
}));

const script = Buffer.from("const ready = true;\n");
const preload = "window.preload = true;\n";
const html = Buffer.from(`<!doctype html><title>PictoChat</title><script data-console-preload>${preload}</script>`);
const br = brotliCompressSync(script);
const gz = gzipSync(script);
const indexGz = gzipSync(html);
let directory: string;

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), "pictochat-static-"));
  await mkdir(join(directory, "assets"));
  await Promise.all([
    writeFile(join(directory, "index.html"), html),
    writeFile(join(directory, "index.html.gz"), indexGz),
    writeFile(join(directory, "assets/app-hashed.js"), script),
    writeFile(join(directory, "assets/app-hashed.js.br"), br),
    writeFile(join(directory, "assets/app-hashed.js.gz"), gz),
    writeFile(join(directory, "raw.js"), script),
  ]);
  vi.stubEnv("STATIC_DIR", directory);
  const signals = ["SIGINT", "SIGTERM"] as const;
  const previous = signals.map((signal) => process.listeners(signal));
  try {
    await import("../../server/src/main");
  } finally {
    vi.unstubAllEnvs();
    signals.forEach((signal, i) => {
      for (const listener of process.listeners(signal)) {
        if (!previous[i].includes(listener)) process.removeListener(signal, listener);
      }
    });
  }
});

afterAll(() => rm(directory, { recursive: true, force: true }));

async function request(acceptEncoding?: string, url = "/assets/app-hashed.js", method = "GET") {
  const chunks: Buffer[] = [];
  const response = Object.assign(new Writable({
    write(chunk: Buffer, _encoding, done) {
      chunks.push(chunk);
      done();
    },
  }), { writeHead: vi.fn<(status: number, headers: Record<string, string | number>) => Writable>() });
  response.writeHead.mockReturnValue(response);
  mocks.request!({ url, method, headers: { "accept-encoding": acceptEncoding, host: "localhost:8994" } } as never, response as never);
  await finished(response);
  const [status, headers] = response.writeHead.mock.calls[0];
  return { status, headers, body: Buffer.concat(chunks) };
}

it.each([
  { accept: "gzip, br", encoding: "br" },
  { accept: "GZIP;q=0.8, br;q=0.2", encoding: "gzip" },
  { accept: "x-gzip, identity;q=0", encoding: "gzip" },
  { accept: "gzip;q=0, X-GZIP;q=0.8, br;q=0.2", encoding: "gzip" },
  { accept: "*;q=0.8, br;q=0", encoding: "gzip" },
  { accept: "gzip;q=0, *;q=0, br;q=0.4", encoding: "br" },
  { accept: "br;q=bogus, gzip", encoding: "gzip" },
  { accept: "br;q=0.4, gzip;q=0.5, identity;q=0.6", encoding: undefined },
  { accept: "br;q=0, gzip;q=0", encoding: undefined },
  { accept: "", encoding: undefined },
  { accept: undefined, encoding: undefined },
])("negotiates $accept as $encoding", async ({ accept, encoding }) => {
  const { status, headers, body } = await request(accept);
  expect(status).toBe(200);
  expect(headers).toMatchObject({
    "content-type": "text/javascript",
    "content-length": body.length,
    "cache-control": "public, max-age=31536000, immutable",
    vary: "Accept-Encoding",
  });
  expect(headers["content-encoding"]).toBe(encoding);
  expect(encoding === "br" ? brotliDecompressSync(body) : encoding === "gzip" ? gunzipSync(body) : body).toEqual(script);
});

it("uses the available gzip variant for a route falling back to the SPA document", async () => {
  const response = await request("br, gzip", "/some/route");
  expect(response.status).toBe(200);
  expect(response.headers).toMatchObject({
    "content-type": "text/html; charset=utf-8", "content-encoding": "gzip", "cache-control": "no-cache",
  });
  expect(gunzipSync(response.body)).toEqual(html);
});

it("sends the exact preload script hash and origin-only referrer policy", async () => {
  const { headers } = await request("gzip", "/?s=ABC123");
  const hash = createHash("sha256").update(preload).digest("base64");
  expect(headers).toMatchObject({
    "x-content-type-options": "nosniff",
    "x-frame-options": "DENY",
    "cross-origin-resource-policy": "same-origin",
    "referrer-policy": "strict-origin",
  });
  const directives = String(headers["content-security-policy"]).split("; ");
  expect(directives).toContain(`script-src 'self' 'wasm-unsafe-eval' 'sha256-${hash}'`);
  expect(directives).toContain("connect-src 'self' ws://localhost:8994 wss://localhost:8994");
  expect(directives).toContain("frame-ancestors 'none'");
});

it("serves the original when sidecars are unavailable and returns 406 when identity is excluded", async () => {
  expect((await request("br, gzip", "/raw.js")).body).toEqual(script);
  expect(await request("br, gzip, *;q=0", "/raw.js")).toMatchObject({
    status: 406, headers: { vary: "Accept-Encoding" },
  });
});

it("returns the selected representation's headers and omits its body for HEAD", async () => {
  const response = await request("br, gzip", undefined, "HEAD");
  expect(response.status).toBe(200);
  expect(response.headers).toMatchObject({ "content-encoding": "br", "content-length": br.length, vary: "Accept-Encoding" });
  expect(response.body.length).toBe(0);
});
