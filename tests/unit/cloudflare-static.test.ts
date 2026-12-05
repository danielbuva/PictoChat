import { brotliCompressSync, brotliDecompressSync, gzipSync, gunzipSync } from "node:zlib";
import { expect, it } from "vitest";
import { serveMesh } from "../../worker/src/static";

const path = "/assets/console-preview-lite-" + "a".repeat(64) + ".meshbin";
const raw = Buffer.from("local console mesh");
const files = new Map([["", raw], [".br", brotliCompressSync(raw)], [".gz", gzipSync(raw)]]);

function binding(available = files) {
  return { async fetch(request: Request) {
    const suffix = new URL(request.url).pathname.slice(path.length);
    const bytes = available.get(suffix);
    if (!bytes) return new Response(null, { status: 404 });
    expect(request.headers.get("accept-encoding")).toBe("identity");
    expect(request.headers.has("range")).toBe(false);
    const headers = { "content-length": String(bytes.length), etag: `"file${suffix}"` };
    if (request.headers.get("if-none-match") === headers.etag) return new Response(null, { status: 304, headers });
    return new Response(request.method === "HEAD" ? null : new Uint8Array(bytes), { headers });
  } };
}

const url = "https://example.invalid" + path;
it("serves the requested immutable representation and original client preferences through the edge", async () => {
  for (const [accept, encoding] of [["gzip, br", "br"], ["br;q=0, gzip", "gzip"], ["identity", null]] as const) {
    const request = Object.assign(new Request(url, { headers: { "accept-encoding": "br,gzip", range: "bytes=0-2" } }),
      { cf: { clientAcceptEncoding: accept } });
    const result = await serveMesh(request, binding());
    expect(result.status).toBe(200);
    expect(result.headers.get("content-type")).toBe("application/octet-stream");
    expect(result.headers.get("content-encoding")).toBe(encoding);
    expect(result.headers.get("cache-control")).toContain("immutable");
    expect(result.headers.get("vary")).toBe("Accept-Encoding");
    const encoded = Buffer.from(await result.arrayBuffer());
    expect(encoded.length).toBe(Number(result.headers.get("content-length")));
    expect(encoding === "br" ? brotliDecompressSync(encoded) : encoding === "gzip" ? gunzipSync(encoded) : encoded).toEqual(raw);
  }
});

it("handles HEAD, validation, raw fallback, missing and unacceptable representations", async () => {
  const head = await serveMesh(new Request(url, { method: "HEAD", headers: { "accept-encoding": "gzip" } }), binding());
  expect(head.headers.get("content-length")).toBe(String(files.get(".gz")!.length));
  expect(head.body).toBeNull();
  const conditional = await serveMesh(new Request(url, { headers: { "accept-encoding": "br", "if-none-match": '"file.br"' } }), binding());
  expect(conditional.status).toBe(304);
  expect(conditional.body).toBeNull();
  expect(conditional.headers.get("content-encoding")).toBe("br");
  const identityOnly = binding(new Map([["", raw]]));
  const fallback = await serveMesh(new Request(url, { headers: { "accept-encoding": "br" } }), identityOnly);
  expect(fallback.headers.get("content-encoding")).toBeNull();
  expect(await fallback.text()).toBe(raw.toString());
  const unavailable = await serveMesh(new Request(url, { headers: { "accept-encoding": "br, identity;q=0" } }), identityOnly);
  expect(unavailable.status).toBe(406);
  for (const request of [new Request(url + ".br"), new Request(url.replace("lite", "unknown")), new Request(url)]) {
    const missing = await serveMesh(request, binding(new Map()));
    expect(missing.status).toBe(404);
    expect(missing.headers.get("cache-control")).toBe("no-store");
  }
  expect((await serveMesh(new Request(url, { method: "POST" }), binding())).status).toBe(405);
});
