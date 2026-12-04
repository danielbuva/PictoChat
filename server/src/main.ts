import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";
import { pipeline } from "node:stream";
import { fileURLToPath } from "node:url";
import { WebSocketServer, type WebSocket } from "ws";
import { MAX_FRAME_BYTES } from "@pictochat/shared";
import { CLOSE, Hub, MAX_REPLAY_BYTES } from "./hub";
import { IpLimiter, clientIp, parseTrustProxy } from "./ip";
import { staticSecurityHeaders } from "./securityHeaders";
import { parseOriginAllowlist, websocketOriginAllowed } from "./origin";
import { configurePublicRelay, PUBLIC_WS_PATH } from "./publicRelay";
import { feedbackHandler, FEEDBACK_PREPARE, FEEDBACK_SUBMIT } from "./feedback";

const env = process.env;
const int = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) ? Number(v) : d);

const PORT = int(env.PORT, 8787);
const MAX_CONN_PER_IP = int(env.MAX_CONN_PER_IP, 12);
const MAX_CONNECTIONS = int(env.MAX_CONNECTIONS, 5000);
const TRUST_PROXY = parseTrustProxy(env.TRUST_PROXY);
const ALLOWED_ORIGINS = parseOriginAllowlist(env.ALLOWED_ORIGINS);
/** Drop clients that stop reading (backpressure) once this much is queued. */
const MAX_BUFFERED = 1 << 20;
const here = fileURLToPath(new URL(".", import.meta.url));
const STATIC_DIR = resolve(env.STATIC_DIR ?? join(here, "../../client/dist"));
const securityHeaders = staticSecurityHeaders(STATIC_DIR, env.WS_CONNECT_URL ?? env.VITE_WS_URL);

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".png": "image/png",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".glb": "model/gltf-binary",
  ".ogg": "audio/ogg",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".webmanifest": "application/manifest+json",
  // Emulator cores (client/public/cores): streaming compilation needs this type.
  ".wasm": "application/wasm",
};

const PRECOMPRESSED = [
  { encoding: "br", suffix: ".br" },
  { encoding: "gzip", suffix: ".gz" },
] as const;

function negotiateAsset(file: string, acceptEncoding: string | undefined) {
  const weights = new Map<string, number>();
  for (const value of acceptEncoding?.toLowerCase().split(",") ?? []) {
    const [coding, ...params] = value.split(";").map((part) => part.trim());
    if (!coding) continue;
    const encoding = coding === "x-gzip" ? "gzip" : coding;
    const q = params.find((param) => /^q\s*=/.test(param))?.replace(/^q\s*=\s*/, "");
    const weight = q === undefined ? 1 : /^(?:0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/.test(q) ? Number(q) : 0;
    weights.set(encoding, Math.max(weight, weights.get(encoding) ?? 0));
  }
  const wildcard = weights.get("*");
  const identity = weights.get("identity") ?? (wildcard === 0 ? 0 : undefined);

  // Prefer Brotli on ties. An implicit identity coding remains the fallback.
  const candidates = PRECOMPRESSED.map((candidate) => ({
    ...candidate, weight: weights.get(candidate.encoding) ?? wildcard ?? 0,
  })).sort((a, b) => b.weight - a.weight);
  for (const { encoding, suffix, weight } of candidates) {
    if (weight <= 0 || weight < (identity ?? 0)) continue;
    const path = file + suffix;
    const stat = statSync(path, { throwIfNoEntry: false });
    if (stat && !stat.isDirectory()) return { path, encoding, size: stat.size };
  }
  if (identity === 0) return null;
  return { path: file, encoding: undefined, size: statSync(file).size };
}

const hub = new Hub({
  maxSessions: int(env.MAX_SESSIONS, 2000),
  maxSeats: int(env.MAX_SEATS, 4000),
  maxReplayBytes: int(env.MAX_REPLAY_BYTES, MAX_REPLAY_BYTES),
});
const publicRelay = configurePublicRelay(env, TRUST_PROXY);

const handleFeedback = feedbackHandler(env, TRUST_PROXY, ALLOWED_ORIGINS);
const http = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? "/", "http://x");
    if (url.pathname === "/health") {
      res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
      res.end(JSON.stringify({ ok: true, ...hub.stats(), connections: wss.clients.size }));
      return;
    }
    if (url.pathname === "/api/public-rooms") {
      if (req.method !== "GET") {
        res.writeHead(405, { allow: "GET", "cache-control": "no-store" }).end();
        return;
      }
      const discovery = await publicRelay?.discover();
      res.writeHead(discovery?.rooms.length ? 200 : 404, {
        "content-type": "application/json",
        "cache-control": "no-store",
      }).end(JSON.stringify(discovery ?? { rooms: [] }));
      return;
    }
    if (url.pathname === "/api/public-rooms/delete") {
      res.setHeader("cache-control", "no-store");
      res.setHeader("content-type", "application/json");
      if (req.method !== "POST") {
        res.writeHead(405, { allow: "POST" }).end();
        return;
      }
      if (req.headers["transfer-encoding"] || (req.headers["content-length"] && req.headers["content-length"] !== "0")) {
        res.writeHead(400).end(JSON.stringify({ outcome: "unconfirmed" }));
        return;
      }
      if (!websocketOriginAllowed(req.headers.origin, req, ALLOWED_ORIGINS, TRUST_PROXY)) {
        res.writeHead(403).end(JSON.stringify({ outcome: "unconfirmed" }));
        return;
      }
      const result = await publicRelay?.eraseGuest(req);
      res.writeHead(result?.status ?? 503).end(JSON.stringify({ outcome: result?.outcome ?? "unconfirmed" }));
      return;
    }
    if (url.pathname === FEEDBACK_PREPARE || url.pathname === FEEDBACK_SUBMIT) {
      void handleFeedback(req, res, url.pathname).catch(() => {
        if (!res.headersSent) res.writeHead(503);
        res.end();
      });
      return;
    }
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405, { allow: "GET, HEAD" }).end();
      return;
    }
    // Static client (production). SPA fallback to index.html.
    let path: string;
    try {
      path = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, "");
    } catch {
      res.writeHead(400).end("bad request");
      return;
    }
    let file = join(STATIC_DIR, path);
    if (path.includes("\0") || !(file + sep).startsWith(STATIC_DIR + sep) || !existsSync(file) || statSync(file).isDirectory()) {
      // During a release change, old hashed URLs must never get the new document.
      if (/^\/(?:assets|console-posters|cores|icons)\/|^\/(?:service-worker\.js|app\.webmanifest)$/.test(path)) {
        res.writeHead(404, { "cache-control": "no-store" }).end("asset not found");
        return;
      }
      file = join(STATIC_DIR, "index.html");
    }
    if (!existsSync(file)) {
      res.writeHead(404).end("client not built");
      return;
    }
    const asset = negotiateAsset(file, req.headers?.["accept-encoding"]);
    if (!asset) {
      res.writeHead(406, { vary: "Accept-Encoding" }).end();
      return;
    }
    const ext = extname(file);
    res.writeHead(200, {
      "content-type": MIME[ext] ?? "application/octet-stream",
      "content-length": asset.size,
      "vary": "Accept-Encoding",
      ...(asset.encoding && { "content-encoding": asset.encoding }),
      "cache-control": file.includes(`${sep}assets${sep}`) ? "public, max-age=31536000, immutable" : "no-cache",
      ...securityHeaders(req.headers?.host),
    });
    if (req.method === "HEAD") {
      res.end();
      return;
    }
    pipeline(createReadStream(asset.path), res, () => {});
  } catch (e) {
    console.error("http error", e);
    if (!res.headersSent) res.writeHead(500);
    res.end();
  }
});

const wss = new WebSocketServer({
  noServer: true,
  maxPayload: MAX_FRAME_BYTES,
  perMessageDeflate: false,
});
http.on("upgrade", (req, socket, head) => {
  const path = req.url?.split("?", 1)[0];
  const target = path === "/ws" ? wss : path === PUBLIC_WS_PATH && publicRelay?.enabled ? publicRelay.wss : undefined;
  const origin = req.headers.origin;
  const denied = (path === PUBLIC_WS_PATH && origin === undefined) ||
    !websocketOriginAllowed(origin, req, ALLOWED_ORIGINS, TRUST_PROXY);
  const busy = stopping || (path === PUBLIC_WS_PATH && publicRelay && !publicRelay.canUpgrade());
  if (!target || denied || busy) {
    const status = busy ? "503 Service Unavailable" : !target ? "404 Not Found" : "403 Forbidden";
    socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    return;
  }
  target.handleUpgrade(req, socket, head, (ws) => target.emit("connection", ws, req));
});
const perIp = new IpLimiter(MAX_CONN_PER_IP);
const alive = new WeakMap<WebSocket, boolean>();

wss.on("connection", (ws, req) => {
  // ws handles closing on protocol errors, including during a close handshake.
  ws.on("error", () => {});
  const ip = clientIp(req, TRUST_PROXY);
  if (wss.clients.size > MAX_CONNECTIONS) {
    ws.close(CLOSE.TRY_AGAIN, "server busy");
    return;
  }
  if (!perIp.acquire(ip)) {
    ws.close(CLOSE.POLICY, "too many connections");
    return;
  }
  alive.set(ws, true);
  ws.on("pong", () => alive.set(ws, true));

  const conn = hub.connect({
    send: (m) => {
      if (ws.readyState !== ws.OPEN) return false;
      if (ws.bufferedAmount > MAX_BUFFERED) {
        ws.terminate();
        return false;
      }
      ws.send(JSON.stringify(m));
      return true;
    },
    close: (code, reason) => ws.close(code, reason),
  });

  ws.on("message", (data, isBinary) => {
    alive.set(ws, true);
    conn.frame(isBinary ? null : data.toString());
  });
  ws.on("close", () => {
    perIp.release(ip);
    conn.close();
  });
});

// Server-side keepalive: terminate peers that miss a ping round (dead TCP).
setInterval(() => {
  for (const ws of wss.clients) {
    if (!alive.get(ws)) {
      ws.terminate();
      continue;
    }
    alive.set(ws, false);
    ws.ping();
  }
}, 20_000).unref();

http.listen(PORT, () => console.log(`pictochat server on :${PORT} (trust proxy: ${TRUST_PROXY})`));

// Graceful shutdown (deploys): tell clients to reconnect, then exit.
let stopping = false;
function shutdown() {
  if (stopping) return;
  stopping = true;
  http.close();
  for (const ws of wss.clients) ws.close(1012, "restarting");
  publicRelay?.close();
  setTimeout(() => process.exit(0), 1500).unref();
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
