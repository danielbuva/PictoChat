import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";
import { pipeline } from "node:stream";
import { fileURLToPath } from "node:url";
import { WebSocketServer, type WebSocket } from "ws";
import { MAX_FRAME_BYTES } from "@pictochat/shared";
import { CLOSE, Hub, MAX_REPLAY_BYTES } from "./hub";
import { IpLimiter, clientIp, parseTrustProxy } from "./ip";

const env = process.env;
const int = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) ? Number(v) : d);

const PORT = int(env.PORT, 8787);
const MAX_CONN_PER_IP = int(env.MAX_CONN_PER_IP, 12);
const MAX_CONNECTIONS = int(env.MAX_CONNECTIONS, 5000);
const TRUST_PROXY = parseTrustProxy(env.TRUST_PROXY);
/** Comma-separated list of allowed page origins for /ws. Empty = allow any. */
const ALLOWED_ORIGINS = (env.ALLOWED_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
/** Drop clients that stop reading (backpressure) once this much is queued. */
const MAX_BUFFERED = 1 << 20;
const here = fileURLToPath(new URL(".", import.meta.url));
const STATIC_DIR = resolve(env.STATIC_DIR ?? join(here, "../../client/dist"));

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".glb": "model/gltf-binary",
  ".ogg": "audio/ogg",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".webmanifest": "application/manifest+json",
};

const hub = new Hub({
  maxSessions: int(env.MAX_SESSIONS, 2000),
  maxSeats: int(env.MAX_SEATS, 4000),
  maxReplayBytes: int(env.MAX_REPLAY_BYTES, MAX_REPLAY_BYTES),
});

const http = createServer((req, res) => {
  try {
    const url = new URL(req.url ?? "/", "http://x");
    if (url.pathname === "/health") {
      res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
      res.end(JSON.stringify({ ok: true, ...hub.stats(), connections: wss.clients.size }));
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
      file = join(STATIC_DIR, "index.html");
    }
    if (!existsSync(file)) {
      res.writeHead(404).end("client not built");
      return;
    }
    const ext = extname(file);
    res.writeHead(200, {
      "content-type": MIME[ext] ?? "application/octet-stream",
      "cache-control": file.includes(`${sep}assets${sep}`) ? "public, max-age=31536000, immutable" : "no-cache",
      "x-content-type-options": "nosniff",
      // The session code lives in the URL: never leak it to other sites.
      "referrer-policy": "same-origin",
    });
    if (req.method === "HEAD") {
      res.end();
      return;
    }
    pipeline(createReadStream(file), res, () => {});
  } catch (e) {
    console.error("http error", e);
    if (!res.headersSent) res.writeHead(500);
    res.end();
  }
});

const wss = new WebSocketServer({
  server: http,
  path: "/ws",
  maxPayload: MAX_FRAME_BYTES,
  perMessageDeflate: false,
  verifyClient: ({ origin }: { origin?: string }) =>
    ALLOWED_ORIGINS.length === 0 || (origin !== undefined && ALLOWED_ORIGINS.includes(origin)),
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
      if (ws.readyState !== ws.OPEN) return;
      if (ws.bufferedAmount > MAX_BUFFERED) {
        ws.terminate();
        return;
      }
      ws.send(JSON.stringify(m));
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
  setTimeout(() => process.exit(0), 1500).unref();
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
