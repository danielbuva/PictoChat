import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { on, once } from "node:events";
import { existsSync, realpathSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { connect as http2Connect } from "node:http2";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import WebSocket from "ws";

const timeoutMs = 10_000;
const maxBodyBytes = 2 * 1024 * 1024;
const encodings = { br: brotliDecompressSync, gzip: gunzipSync };
const sha256 = (bytes) => `sha256-${createHash("sha256").update(bytes).digest("base64")}`;
const directives = (headers) => new Set(String(headers["cache-control"] ?? "").toLowerCase().split(",").map((part) => part.trim()));

export function releaseOrigin(input, loopback) {
  const url = new URL(input);
  assert(url.pathname === "/" && !url.username && !url.password && !url.search && !url.hash, "Supply the app origin without credentials, a path or query parameters");
  if (loopback) {
    assert(url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname), "--loopback requires a local HTTP origin");
  } else {
    assert(url.protocol === "https:", "A deployed origin must use HTTPS");
  }
  return url;
}

async function readBody(stream) {
  const chunks = [];
  let size = 0;
  for await (const chunk of stream) {
    size += chunk.length;
    assert(size <= maxBodyBytes, "Release probe response exceeded its size limit");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

async function requestLocal(origin, path, method, encoding) {
  const response = await new Promise((resolve, reject) => {
    const request = httpRequest(new URL(path, origin), {
      method, headers: { "accept-encoding": encoding }, signal: AbortSignal.timeout(timeoutMs),
    }, resolve);
    request.once("error", reject);
    request.end();
  });
  assert.equal(response.httpVersion, "1.1", "The loopback production server must speak HTTP/1.1");
  return { status: response.statusCode, headers: response.headers, body: await readBody(response) };
}

async function requestHttp2(session, path, method, encoding) {
  const stream = session.request({ ":path": path, ":method": method, "accept-encoding": encoding }, { signal: AbortSignal.timeout(timeoutMs) });
  const [headers] = await once(stream, "response");
  return { status: headers[":status"], headers, body: await readBody(stream) };
}

function checkResponse(response, path, mime) {
  assert.equal(response.status, 200, `${path} must return HTTP 200`);
  assert.match(String(response.headers["content-type"] ?? ""), mime, `${path} returned an unexpected content type`);
}

function checkRevalidation(response, path) {
  const cache = directives(response.headers);
  const sharedFreshness = [...cache].some((part) => /^s-maxage=[1-9]/.test(part));
  const immediatelyStale = cache.has("max-age=0") && cache.has("must-revalidate") && !sharedFreshness;
  const revalidates = cache.has("no-cache") || cache.has("no-store") || immediatelyStale;
  assert(revalidates && !cache.has("immutable"), `${path} must revalidate on repeat requests`);
}

function checkImmutableAsset(response, path, mime, encoding) {
  checkResponse(response, path, mime);
  assert.equal(response.headers["content-encoding"] ?? "identity", encoding, `${path} must honor Accept-Encoding: ${encoding}`);
  assert(String(response.headers.vary ?? "").toLowerCase().split(",").some((part) => part.trim() === "accept-encoding"), `${path} must vary by Accept-Encoding`);
  const cache = directives(response.headers);
  const positiveMaxAge = [...cache].some((part) => /^max-age=[1-9]\d*$/.test(part));
  const restrictsCaching = ["private", "no-cache", "no-store"].some((part) => cache.has(part));
  assert(cache.has("public") && cache.has("immutable") && positiveMaxAge && !restrictsCaching, `${path} must be publicly cacheable and immutable`);
}

export async function checkStaticRelease(request) {
  const javascript = /^(?:text|application)\/javascript(?:;|$)/i;
  const [health, document, worker] = await Promise.all([request("/health"), request("/"), request("/service-worker.js")]);
  checkResponse(health, "/health", /^application\/json(?:;|$)/i);
  assert.equal(JSON.parse(health.body.toString()).ok, true, "/health must report ok");
  assert(directives(health.headers).has("no-store"), "/health must bypass caches");
  checkResponse(document, "/", /^text\/html(?:;|$)/i);
  checkRevalidation(document, "/");
  checkResponse(worker, "/service-worker.js", javascript);
  checkRevalidation(worker, "/service-worker.js");
  assert.equal(worker.headers["x-content-type-options"], "nosniff", "/service-worker.js must declare nosniff");
  assert.equal(worker.headers["service-worker-allowed"] ?? "/", "/", "/service-worker.js must allow the root scope");

  const html = document.body.toString().replace(/\r\n?/g, "\n");
  const preload = html.match(/<script data-console-preload>([\s\S]*?)<\/script>/)?.[1];
  assert(preload, "Missing the inline console preload");
  const csp = String(document.headers["content-security-policy"] ?? "");
  const scriptSources = (csp.match(/(?:^|;)\s*script-src-elem\s+([^;]+)/) ?? csp.match(/(?:^|;)\s*script-src\s+([^;]+)/))?.[1]?.trim().split(/\s+/) ?? [];
  assert(scriptSources.includes(`'${sha256(preload)}'`), "CSP must authorize the literal inline preload hash");
  assert(!scriptSources.includes("'unsafe-inline'") && !scriptSources.includes("'unsafe-eval'"), "CSP must lock down inline scripts and JavaScript evaluation");

  const entry = html.match(/<script\b[^>]*\btype="module"[^>]*\bsrc="(\/assets\/index-[\w-]+\.js)"/)?.[1];
  const geometry = preload.match(/"(assets\/console-lite-[\da-f]{64}\.meshbin)"/)?.[1];
  assert(entry && geometry, "Missing the fingerprinted entry script or default geometry");
  const source = worker.body.toString();
  const version = source.match(/^const VERSION = "([\da-f]{24})";$/m)?.[1];
  const manifest = source.match(/^const RELEASE = (.*);$/m)?.[1];
  assert(version && manifest, "Service worker is missing its build-versioned release manifest");
  const release = JSON.parse(manifest);
  assert(release.shell?.includes(entry.slice(1)) && release.files?.["index.html"] === sha256(document.body),
    "Service worker and live document belong to different releases");

  const identity = await request(entry);
  checkImmutableAsset(identity, entry, javascript, "identity");
  assert.equal(release.files[entry.slice(1)], sha256(identity.body), "Service worker and live entry script belong to different releases");
  const assetBytes = await Promise.all(Object.entries(encodings).map(async ([encoding, decompress]) => {
    const [script, mesh] = await Promise.all([request(entry, "GET", encoding), request(`/${geometry}`, "HEAD", encoding)]);
    checkImmutableAsset(script, entry, javascript, encoding);
    checkImmutableAsset(mesh, `/${geometry}`, /^application\/octet-stream(?:;|$)/i, encoding);
    assert(decompress(script.body, { maxOutputLength: maxBodyBytes }).equals(identity.body), `${entry} ${encoding} content must decode to the release script`);
    return [encoding, script.body.length];
  }));
  return { release: version, preloadHash: sha256(preload), compressedEntryBytes: Object.fromEntries(assetBytes), workerCacheControl: worker.headers["cache-control"] };
}

async function chatSmoke(origin) {
  const url = new URL("/ws", origin);
  url.protocol = origin.protocol === "https:" ? "wss:" : "ws:";
  const session = `SMOKE${randomBytes(12).toString("hex").toUpperCase()}`;
  const sockets = [];
  const signal = AbortSignal.timeout(timeoutMs);

  async function join(nickname) {
    const socket = new WebSocket(url, { origin: origin.origin, handshakeTimeout: timeoutMs, maxPayload: 64 * 1024 });
    const abort = new AbortController();
    socket.on("error", () => {});
    socket.once("close", () => abort.abort());
    sockets.push(socket);
    const read = on(socket, "message", { signal: AbortSignal.any([signal, abort.signal]) });
    const send = (frame) => socket.send(JSON.stringify(frame));
    const next = async (type) => {
      for (;;) {
        const { value: [raw] } = await read.next();
        const frame = JSON.parse(raw.toString());
        assert(frame.t !== "error" && frame.t !== "full", `Private chat rejected the synthetic ${type} step`);
        if (frame.t === type) return frame;
      }
    };
    await once(socket, "open", { signal });
    send({ t: "hello", v: 1, session, nickname, color: 1 });
    const { you, room } = await next("welcome");
    assert(you?.id && you.nickname === nickname && room === null, "Welcome must identify the new synthetic member");
    send({ t: "join", room: 0 });
    const joined = await next("joined");
    assert.equal(joined.room, 0, "Chat must join Room A");
    return { send, next, id: you.id, joined };
  }

  try {
    const writer = await join("Smoke A");
    const reader = await join("Smoke B");
    assert.deepEqual(reader.joined.members.map((member) => member.id).sort(), [writer.id, reader.id].sort(), "Both synthetic peers must share one private room");
    const id = randomBytes(12).toString("hex");
    // One black pixel followed by blank pixels in the 228×16 message rectangle.
    const data = Buffer.from([1, 1, ...Array.from({ length: 14 }, () => [255, 0]).flat(), 77, 0]).toString("base64");
    writer.send({ t: "send", id, w: 228, h: 16, data });
    const [echo, delivered] = await Promise.all([writer.next("message"), reader.next("message")]);
    assert.deepEqual(delivered.msg, echo.msg, "Both peers must receive the same drawing");
    assert(delivered.msg.id === id && delivered.msg.from.id === writer.id && delivered.msg.data === data && delivered.msg.room === 0,
      "The delivered drawing must match the synthetic sender and message");
    const ack = await writer.next("ack");
    assert(ack.id === id && ack.seq === delivered.msg.seq, "The sender must receive the matching acknowledgement");
    await Promise.all([writer, reader].map(async (peer) => {
      peer.send({ t: "leave" });
      await peer.next("left");
    }));
  } finally {
    for (const socket of sockets) socket.terminate();
  }
}

export async function checkRelease(input, { loopback = false } = {}) {
  const origin = releaseOrigin(input, loopback);
  const session = loopback ? undefined : http2Connect(origin.origin);
  try {
    if (session) {
      session.on("error", () => {});
      await once(session, "connect", { signal: AbortSignal.timeout(timeoutMs) });
      assert(session.encrypted && session.alpnProtocol === "h2", "Deployed HTTPS origin must negotiate HTTP/2");
    }
    const release = await checkStaticRelease((path, method = "GET", encoding = "identity") => session
      ? requestHttp2(session, path, method, encoding) : requestLocal(origin, path, method, encoding));
    await chatSmoke(origin);
    return { origin: origin.origin, transport: loopback ? "HTTP/1.1 (loopback only)" : "HTTPS / HTTP/2", ...release, privateChat: "passed" };
  } finally {
    session?.destroy();
  }
}

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { values, positionals } = parseArgs({ options: { loopback: { type: "boolean" }, help: { type: "boolean" } }, allowPositionals: true });
    const usage = "Usage: node scripts/check-release.mjs [--loopback] <app-origin>";
    if (values.help) console.log(usage);
    else {
      assert.equal(positionals.length, 1, usage);
      console.log(JSON.stringify(await checkRelease(positionals[0], { loopback: values.loopback }), null, 2));
    }
  } catch (error) {
    console.error(`Release smoke failed: ${error.message}`);
    process.exitCode = 1;
  }
}
