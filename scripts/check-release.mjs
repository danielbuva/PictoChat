import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { on, once } from "node:events";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { connect as http2Connect } from "node:http2";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { setTimeout as sleep } from "node:timers/promises";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import WebSocket from "ws";

const timeoutMs = 10_000;
const maxBodyBytes = 2 * 1024 * 1024;
const serviceWorkerVersion = /^const VERSION = "([\da-f]{24})";$/m;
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

function requestHeaders(method, encoding, browserOrigin) {
  return {
    "accept-encoding": encoding,
    ...(method === "POST" && { "content-length": "0" }),
    ...(browserOrigin && { origin: browserOrigin }),
  };
}

async function requestLocal(origin, path, method, encoding, browserOrigin) {
  const response = await new Promise((resolve, reject) => {
    const request = httpRequest(new URL(path, origin), {
      method,
      headers: requestHeaders(method, encoding, browserOrigin),
      signal: AbortSignal.timeout(timeoutMs),
    }, resolve);
    request.once("error", reject);
    request.end();
  });
  assert.equal(response.httpVersion, "1.1", "The loopback production server must speak HTTP/1.1");
  return { status: response.statusCode, headers: response.headers, body: await readBody(response) };
}

async function requestHttp2(session, path, method, encoding, browserOrigin) {
  const stream = session.request({
    ":path": path, ":method": method, ...requestHeaders(method, encoding, browserOrigin),
  }, { endStream: true, signal: AbortSignal.timeout(timeoutMs) });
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

function checkImmutableAsset(response, path, mime, encoding, edgeManaged = false) {
  checkResponse(response, path, mime);
  const received = response.headers["content-encoding"] ?? "identity";
  assert(received === encoding || (edgeManaged && received === "identity"), `${path} must honor Accept-Encoding: ${encoding}`);
  if (!edgeManaged || received !== "identity") {
    assert(String(response.headers.vary ?? "").toLowerCase().split(",").some((part) => part.trim() === "accept-encoding"), `${path} must vary by Accept-Encoding`);
  }
  const cache = directives(response.headers);
  const positiveMaxAge = [...cache].some((part) => /^max-age=[1-9]\d*$/.test(part));
  const restrictsCaching = ["private", "no-cache", "no-store"].some((part) => cache.has(part));
  assert(cache.has("public") && cache.has("immutable") && positiveMaxAge && !restrictsCaching, `${path} must be publicly cacheable and immutable`);
  return received;
}

export async function checkStaticRelease(request, { expectPrivateOnly = false, expectPublicClosed = false, expectedVersion, expectRelease = expectedVersion } = {}) {
  const javascript = /^(?:text|application)\/javascript(?:;|$)/i;
  const [health, document, worker] = await Promise.all([request("/health"), request("/"), request("/service-worker.js")]);
  checkResponse(health, "/health", /^application\/json(?:;|$)/i);
  const { ok, relay } = JSON.parse(health.body.toString());
  assert.equal(ok, true, "/health must report ok");
  const edgeManaged = relay === "durable-object";
  assert(directives(health.headers).has("no-store"), "/health must bypass caches");
  checkResponse(document, "/", /^text\/html(?:;|$)/i);
  checkRevalidation(document, "/");
  assert.equal(document.headers["referrer-policy"], "strict-origin", "The document must keep the invitation out of referrers");
  assert.equal(document.headers["x-frame-options"], "DENY", "The document must deny framing");
  checkResponse(worker, "/service-worker.js", javascript);
  checkRevalidation(worker, "/service-worker.js");
  assert.equal(worker.headers["x-content-type-options"], "nosniff", "/service-worker.js must declare nosniff");
  assert.equal(worker.headers["service-worker-allowed"] ?? "/", "/", "/service-worker.js must allow the root scope");

  const html = document.body.toString().replace(/\r\n?/g, "\n");
  const preload = html.match(/<script data-console-preload>([\s\S]*?)<\/script>/)?.[1];
  assert(preload, "Missing the inline console preload");
  const csp = String(document.headers["content-security-policy"] ?? "");
  assert.match(csp, /(?:^|;)\s*frame-ancestors\s+'none'\s*(?:;|$)/, "CSP must keep the document out of frames");
  const scriptSources = (csp.match(/(?:^|;)\s*script-src-elem\s+([^;]+)/) ?? csp.match(/(?:^|;)\s*script-src\s+([^;]+)/))?.[1]?.trim().split(/\s+/) ?? [];
  assert(scriptSources.includes(`'${sha256(preload)}'`), "CSP must authorize the literal inline preload hash");
  assert(!scriptSources.includes("'unsafe-inline'") && !scriptSources.includes("'unsafe-eval'"), "CSP must lock down inline scripts and JavaScript evaluation");

  const entry = html.match(/<script\b[^>]*\btype="module"[^>]*\bsrc="(\/assets\/index-[\w-]+\.js)"/)?.[1];
  const geometry = preload.match(/(["'`])(assets\/console-lite-[\da-f]{64}\.meshbin)\1/)?.[2];
  assert(entry && geometry, "Missing the fingerprinted entry script or default geometry");
  const source = worker.body.toString();
  const version = source.match(serviceWorkerVersion)?.[1];
  const manifest = source.match(/^const RELEASE = (.*);$/m)?.[1];
  assert(version && manifest, "Service worker is missing its build-versioned release manifest");
  if (expectRelease !== undefined) {
    assert.equal(version, expectRelease, "The deployed service worker must match the packaged release (the locally built release)");
  }
  const release = JSON.parse(manifest);
  assert(release.shell?.includes(entry.slice(1)) && release.files?.["index.html"] === sha256(document.body),
    "Service worker and live document belong to different releases");
  if (expectPrivateOnly) {
    assert(!Object.keys(release.files).some((path) => /^assets\/PublicRoomPanel-[\w-]+\.js$/.test(path)),
      "Private-only deployment must omit the opt-in public room panel");
  } else if (expectPublicClosed) {
    assert(Object.keys(release.files).some((path) => /^assets\/PublicRoomPanel-[\w-]+\.js$/.test(path)),
      "The v1 deployment must include the public room panel");
  }

  const identity = await request(entry);
  checkImmutableAsset(identity, entry, javascript, "identity", edgeManaged);
  assert.equal(release.files[entry.slice(1)], sha256(identity.body), "Service worker and live entry script belong to different releases");
  const assetBytes = await Promise.all(Object.entries(encodings).map(async ([encoding, decompress]) => {
    const [script, mesh] = await Promise.all([request(entry, "GET", encoding), request(`/${geometry}`, "HEAD", encoding)]);
    const received = checkImmutableAsset(script, entry, javascript, encoding, edgeManaged);
    checkImmutableAsset(mesh, `/${geometry}`, /^application\/octet-stream(?:;|$)/i, encoding);
    const decoded = received === "identity" ? script.body : decompress(script.body, { maxOutputLength: maxBodyBytes });
    assert(decoded.equals(identity.body), `${entry} ${encoding} content must decode to the release script`);
    return [encoding, received === "identity" ? null : script.body.length];
  }));
  return { release: version, relay: relay ?? "node", preloadHash: sha256(preload), identityEntryBytes: identity.body.length,
    compressedEntryBytes: Object.fromEntries(assetBytes), workerCacheControl: worker.headers["cache-control"] };
}

function relayUrl(origin, path) {
  const url = new URL(path, origin);
  url.protocol = origin.protocol === "https:" ? "wss:" : "ws:";
  return url;
}

async function checkUpgradeRejection(origin, path, browserOrigin, expectedStatus) {
  const socket = new WebSocket(relayUrl(origin, path), { origin: browserOrigin, handshakeTimeout: timeoutMs });
  try {
    const status = await new Promise((resolve, reject) => {
      socket.once("error", reject);
      socket.once("open", () => reject(new Error(`${path} accepted an unexpected WebSocket upgrade`)));
      socket.once("unexpected-response", (_request, response) => {
        response.resume();
        resolve(response.statusCode);
      });
    });
    assert.equal(status, expectedStatus, `${path} must reject the WebSocket upgrade with HTTP ${expectedStatus}`);
  } finally {
    socket.terminate();
  }
}

async function checkOriginRejections(origin, request, { expectPrivateOnly, expectPublicClosed, expectHostedFeedback }) {
  const foreignOrigin = "https://dualscreen-smoke.invalid";
  const [feedback, erasure] = await Promise.all([
    request("/api/feedback/prepare", "POST", "identity", foreignOrigin),
    request("/api/public-rooms/delete", "POST", "identity", foreignOrigin),
    checkUpgradeRejection(origin, "/ws?room=SMOKEREJECT", foreignOrigin, 403),
  ]);
  assert.equal(feedback.status, 403, "Feedback must reject cross-origin preparation");
  assert.equal(erasure.status, 403, "Public guest erasure must reject cross-origin requests");
  if (expectPrivateOnly || expectPublicClosed) {
    const [discovery] = await Promise.all([
      request("/api/public-rooms"),
      checkUpgradeRejection(origin, "/ws/public", origin.origin, 404),
    ]);
    assert.equal(discovery.status, 404, "Deployment must keep public discovery closed");
    assert.deepEqual(JSON.parse(discovery.body.toString()), { rooms: [] }, "Closed public discovery must return an empty room list");
  }
  if (expectPrivateOnly || expectPublicClosed || expectHostedFeedback) {
    const [feedbackPrepare, feedbackSubmit, previewProbe] = await Promise.all([
      request("/api/feedback/prepare", "POST", "identity", origin.origin),
      request("/api/feedback", "POST", "identity", origin.origin),
      request("/api/feedback/preview/prepare", "POST", "identity", origin.origin),
    ]);
    if (expectHostedFeedback) {
      assert.equal(feedbackPrepare.status, 200, "Production feedback must provide an available challenge");
      const { available, challenge } = JSON.parse(feedbackPrepare.body.toString());
      assert.equal(available, true, "Production feedback must report availability");
      assert.match(challenge, /^\d{13}\.[a-f0-9]{32}\.[a-f0-9]{64}$/, "Production feedback must return a signed challenge");
      assert.equal(feedbackSubmit.status, 400, "Production feedback must reject an empty submission");
    } else {
      assert.equal(feedbackPrepare.status, 503, "This deployment must keep hosted feedback preparation closed");
      assert.equal(feedbackSubmit.status, 503, "This deployment must keep hosted feedback submission closed");
    }
    assert.equal(previewProbe.status, 404, "The synthetic preview probe must be closed to unauthenticated requests");
  }
  if (expectPrivateOnly) {
    const guestErasure = await request("/api/public-rooms/delete", "POST", "identity", origin.origin);
    assert.equal(guestErasure.status, 503, "A valid guest-erasure request must report that public service is unavailable");
  }
}

async function chatSmoke(origin) {
  const session = `SMOKE${randomBytes(12).toString("hex").toUpperCase()}`;
  const url = relayUrl(origin, "/ws");
  url.searchParams.set("room", session);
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

export async function checkRelease(input, { loopback = false, expectPrivateOnly = false, expectPublicClosed = false, expectHostedFeedback = false, expectedVersion, expectRelease = expectedVersion } = {}) {
  assert(!(expectPrivateOnly && expectPublicClosed), "Select one public-room package expectation");
  assert(expectRelease === undefined || /^[0-9a-f]{24}$/.test(expectRelease), "Supply a 24-digit hexadecimal release ID");
  const origin = releaseOrigin(input, loopback);
  const session = loopback ? undefined : http2Connect(origin.origin);
  try {
    if (session) {
      session.on("error", () => {});
      await once(session, "connect", { signal: AbortSignal.timeout(timeoutMs) });
      assert(session.encrypted && session.alpnProtocol === "h2", "Deployed HTTPS origin must negotiate HTTP/2");
    }
    const request = (path, method = "GET", encoding = "identity", browserOrigin) => session
      ? requestHttp2(session, path, method, encoding, browserOrigin) : requestLocal(origin, path, method, encoding, browserOrigin);
    const staticOptions = { expectPrivateOnly, expectPublicClosed, expectRelease };
    let release;
    for (let attempt = 1; ; attempt++) {
      try {
        release = await checkStaticRelease(request, staticOptions);
        break;
      } catch (error) {
        if (!expectRelease || attempt >= 6) throw error;
        await sleep(3_000);
      }
    }
    await Promise.all([chatSmoke(origin), checkOriginRejections(origin, request, { expectPrivateOnly, expectPublicClosed, expectHostedFeedback })]);
    return {
      origin: origin.origin, transport: loopback ? "HTTP/1.1 (loopback only)" : "HTTPS / HTTP/2", ...release,
      privateChat: "passed", originRejections: "passed", ...((expectPrivateOnly || expectPublicClosed) && { publicRoomsClosed: "passed" }),
      ...((expectPrivateOnly || expectPublicClosed || expectHostedFeedback) && { [expectHostedFeedback ? "hostedFeedbackAvailable" : "hostedFeedbackClosed"]: "passed" }),
    };
  } finally {
    session?.destroy();
  }
}

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { values, positionals } = parseArgs({
      options: { loopback: { type: "boolean" }, "expect-private-only": { type: "boolean" }, "expect-public-closed": { type: "boolean" },
        "expect-hosted-feedback": { type: "boolean" }, "expect-built-release": { type: "boolean" }, "expect-release": { type: "string" }, help: { type: "boolean" } },
      allowPositionals: true,
    });
    const usage = "Usage: node scripts/check-release.mjs [--loopback] [--expect-private-only | --expect-public-closed] [--expect-hosted-feedback] [--expect-built-release] <app-origin>";
    if (values.help) console.log(usage);
    else {
      assert.equal(positionals.length, 1, usage);
      let expectedVersion;
      if (values["expect-built-release"]) {
        const worker = readFileSync(new URL("../client/dist/service-worker.js", import.meta.url), "utf8");
        expectedVersion = worker.match(serviceWorkerVersion)?.[1];
        assert(expectedVersion, "The local build is missing its service worker version");
      }
      console.log(JSON.stringify(await checkRelease(positionals[0], {
        loopback: values.loopback, expectPrivateOnly: values["expect-private-only"],
        expectPublicClosed: values["expect-public-closed"], expectHostedFeedback: values["expect-hosted-feedback"], expectedVersion, expectRelease: values["expect-release"] ?? expectedVersion,
      }), null, 2));
    }
  } catch (error) {
    console.error(`Release smoke failed: ${error.message}`);
    process.exitCode = 1;
  }
}
