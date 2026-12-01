import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer, type WebSocket } from "ws";
import { MAX_FRAME_BYTES, parseClientMsg } from "@pictochat/shared";
import { Hub } from "./hub";

const PORT = Number(process.env.PORT ?? 8787);
const MAX_CONN_PER_IP = Number(process.env.MAX_CONN_PER_IP ?? 12);
const here = fileURLToPath(new URL(".", import.meta.url));
const STATIC_DIR = resolve(process.env.STATIC_DIR ?? join(here, "../../client/dist"));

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

const hub = new Hub();

const http = createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  if (url.pathname === "/health") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true, ...hub.stats() }));
    return;
  }
  // Static client (production). SPA fallback to index.html.
  let path = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, "");
  let file = join(STATIC_DIR, path);
  if (!file.startsWith(STATIC_DIR) || !existsSync(file) || statSync(file).isDirectory()) {
    file = join(STATIC_DIR, "index.html");
  }
  if (!existsSync(file)) {
    res.writeHead(404).end("client not built");
    return;
  }
  const ext = extname(file);
  res.writeHead(200, {
    "content-type": MIME[ext] ?? "application/octet-stream",
    "cache-control": file.includes("/assets/") ? "public, max-age=31536000, immutable" : "no-cache",
    "x-content-type-options": "nosniff",
  });
  createReadStream(file).pipe(res);
});

const wss = new WebSocketServer({ server: http, path: "/ws", maxPayload: MAX_FRAME_BYTES });
const perIp = new Map<string, number>();
const alive = new WeakMap<WebSocket, boolean>();

wss.on("connection", (ws, req) => {
  const ip = (req.headers["fly-client-ip"] as string) ?? req.socket.remoteAddress ?? "?";
  const n = (perIp.get(ip) ?? 0) + 1;
  if (n > MAX_CONN_PER_IP) {
    ws.close(1008, "too many connections");
    return;
  }
  perIp.set(ip, n);
  alive.set(ws, true);
  ws.on("pong", () => alive.set(ws, true));

  const conn = hub.connect({
    send: (m) => ws.readyState === ws.OPEN && ws.send(JSON.stringify(m)),
    close: (code, reason) => ws.close(code, reason),
  });

  let strikes = 0;
  ws.on("message", (data, isBinary) => {
    const msg = isBinary ? null : parseClientMsg(data.toString());
    if (!msg) {
      ws.send(JSON.stringify({ t: "error", code: "bad_request", message: "invalid frame" }));
      if (++strikes > 10) ws.close(1008, "invalid frames");
      return;
    }
    conn.message(msg);
  });
  ws.on("close", () => {
    const left = (perIp.get(ip) ?? 1) - 1;
    if (left <= 0) perIp.delete(ip);
    else perIp.set(ip, left);
    conn.close();
  });
});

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

http.listen(PORT, () => console.log(`pictochat server on :${PORT}`));
