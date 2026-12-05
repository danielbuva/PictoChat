import { createHash } from "node:crypto";
import { brotliCompressSync, gzipSync } from "node:zlib";
import { expect, it } from "vitest";
import { checkStaticRelease, releaseOrigin } from "../../scripts/check-release.mjs";

const entry = "/assets/index-fixture.js";
const geometry = `/assets/console-lite-${"a".repeat(64)}.meshbin`;
const preload = `  const geometry = "${geometry.slice(1)}";\n`;
const html = `<script data-console-preload>${preload}</script><script type="module" src="${entry}"></script>`;
const entryBody = Buffer.from("export const release = 'fixture';\n");
const hash = (value: string | Buffer) => `sha256-${createHash("sha256").update(value).digest("base64")}`;
const version = "b".repeat(24);
const worker = (index: string, extra: Record<string, string> = {}) => `const VERSION = "${version}";\nconst RELEASE = ${JSON.stringify({
  shell: ["index.html", entry.slice(1)], files: { "index.html": hash(index), [entry.slice(1)]: hash(entryBody), ...extra },
})};\n`;

function fixture(overrides: { preloadQuote?: string; csp?: string; worker?: string; workerCache?: string; wrongGzip?: boolean; meshImmutable?: boolean; healthy?: boolean; edgeManaged?: boolean; identityOnly?: boolean } = {}) {
  const servedPreload = overrides.preloadQuote ? preload.replaceAll('"', overrides.preloadQuote) : preload;
  const servedHtml = html.replace(preload, servedPreload);
  return async (path: string, method = "GET", encoding = "identity") => {
    const respond = (body: string | Buffer, contentType: string, headers: Record<string, string> = {}) => ({
      status: 200, body: Buffer.from(body), headers: { "content-type": contentType, ...headers },
    });
    if (path === "/health") return respond(JSON.stringify({
      ok: overrides.healthy ?? true, ...(overrides.edgeManaged && { relay: "durable-object" }),
    }), "application/json", { "cache-control": "no-store" });
    if (path === "/") return respond(servedHtml, "text/html", {
      "cache-control": "no-cache", "content-security-policy": `${overrides.csp ?? `script-src 'self' '${hash(servedPreload)}'`}; frame-ancestors 'none'`,
      "referrer-policy": "strict-origin", "x-frame-options": "DENY",
    });
    if (path === "/service-worker.js") return respond(overrides.worker ?? worker(servedHtml), "text/javascript", {
      "cache-control": overrides.workerCache ?? "no-cache", "x-content-type-options": "nosniff",
    });
    const identityOnly = path === entry && overrides.identityOnly;
    if (identityOnly) encoding = "identity";
    const headers = {
      "cache-control": path === geometry && overrides.meshImmutable === false ? "no-cache" : "public, max-age=31536000, immutable",
      ...(!identityOnly && { vary: "Accept-Encoding" }),
      ...(encoding !== "identity" && { "content-encoding": encoding }),
    };
    if (path === geometry && method === "HEAD") return respond("", "application/octet-stream", headers);
    if (path === entry) {
      const body = encoding === "br" ? brotliCompressSync(entryBody)
        : encoding === "gzip" ? gzipSync(overrides.wrongGzip ? "wrong release" : entryBody) : entryBody;
      return respond(body, "text/javascript", headers);
    }
    throw new Error(`Unexpected release smoke request ${path}`);
  };
}

it("requires HTTPS by default and restricts loopback mode to a local HTTP origin", () => {
  expect(releaseOrigin("https://preview.example", false).origin).toBe("https://preview.example");
  expect(releaseOrigin("http://127.0.0.1:9006", true).origin).toBe("http://127.0.0.1:9006");
  expect(() => releaseOrigin("http://127.0.0.1:9006", false)).toThrow("HTTPS");
  expect(() => releaseOrigin("http://preview.example", true)).toThrow("local HTTP origin");
  expect(() => releaseOrigin("https://preview.example/somewhere", false)).toThrow("app origin");
});

it("accepts one consistent release with literal CSP and both compressed variants", async () => {
  await expect(checkStaticRelease(fixture())).resolves.toMatchObject({ release: version, preloadHash: hash(preload), workerCacheControl: "no-cache" });
});

it.each(["'", "`"])("reads a minified preload with %s string delimiters", async preloadQuote => {
  await expect(checkStaticRelease(fixture({ preloadQuote }))).resolves.toMatchObject({ release: version });
});

it("checks the packaged release ID and rejects a healthy older release", async () => {
  await expect(checkStaticRelease(fixture(), { expectRelease: version })).resolves.toMatchObject({ release: version });
  await expect(checkStaticRelease(fixture(), { expectRelease: "a".repeat(24) })).rejects.toThrow("must match the packaged release");
});

it("reports identity delivery when the Workers asset edge offers no compression", async () => {
  await expect(checkStaticRelease(fixture({ edgeManaged: true, identityOnly: true }))).resolves.toMatchObject({
    relay: "durable-object", identityEntryBytes: entryBody.length, compressedEntryBytes: { br: null, gzip: null },
  });
});

it("rejects an opt-in public panel in the private-only package", async () => {
  const publicPack = fixture({ worker: worker(html, { "assets/PublicRoomPanel-optin.js": "" }) });
  await expect(checkStaticRelease(publicPack, { expectPrivateOnly: true })).rejects.toThrow("omit the opt-in public room panel");
});

it("requires the public package and matches its release to the deployed build", async () => {
  const publicPack = fixture({ worker: worker(html, { "assets/PublicRoomPanel-optin.js": "" }) });
  await expect(checkStaticRelease(publicPack, { expectPublicClosed: true, expectedVersion: version })).resolves.toMatchObject({ release: version });
  await expect(checkStaticRelease(fixture(), { expectPublicClosed: true })).rejects.toThrow("must include the public room panel");
  await expect(checkStaticRelease(publicPack, { expectedVersion: "a".repeat(24) })).rejects.toThrow("locally built release");
});

it.each([
  [{ healthy: false }, "/health must report ok"],
  [{ csp: `script-src 'self' '${hash(preload.trim())}'` }, "literal inline preload hash"],
  [{ csp: `script-src 'self' '${hash(preload)}'; script-src-elem 'self'` }, "literal inline preload hash"],
  [{ worker: worker(html + "\n") }, "different releases"],
  [{ workerCache: "public, max-age=31536000, immutable" }, "must revalidate"],
  [{ wrongGzip: true }, "gzip content must decode"],
  [{ meshImmutable: false }, "publicly cacheable and immutable"],
  [{ identityOnly: true }, "must vary by Accept-Encoding"],
] as const)("rejects incompatible release metadata %j", async (overrides, error) => {
  await expect(checkStaticRelease(fixture(overrides))).rejects.toThrow(error);
});
