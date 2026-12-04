import { createServer } from "node:http";
import { feedbackHandler, FEEDBACK_PREPARE, FEEDBACK_SUBMIT } from "../../server/src/feedback";
import { parseTrustProxy } from "../../server/src/ip";
import { parseOriginAllowlist, websocketOriginAllowed } from "../../server/src/origin";
import { configurePublicRelay, PUBLIC_WS_PATH } from "../../server/src/publicRelay";

const env = process.env;
const trustProxy = parseTrustProxy(env.TRUST_PROXY);
const allowedOrigins = parseOriginAllowlist(env.ALLOWED_ORIGINS);
const publicRelay = configurePublicRelay(env, trustProxy);
const handleFeedback = feedbackHandler(env, trustProxy, allowedOrigins);
const port = Number(env.PORT);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("The opt-in fixture requires a local PORT");

const server = createServer(async (req, res) => {
  try {
    const { pathname } = new URL(req.url ?? "/", "http://127.0.0.1");
    res.setHeader("cache-control", "no-store");
    if (pathname === FEEDBACK_PREPARE || pathname === FEEDBACK_SUBMIT) {
      await handleFeedback(req, res, pathname);
      return;
    }
    res.setHeader("content-type", "application/json");
    if (pathname === "/health") {
      res.writeHead(200).end(JSON.stringify({ ok: true }));
    } else if (pathname === "/api/public-rooms") {
      if (req.method !== "GET") {
        res.writeHead(405, { allow: "GET" }).end();
        return;
      }
      const discovery = await publicRelay?.discover();
      res.writeHead(discovery?.rooms.length ? 200 : 404).end(JSON.stringify(discovery ?? { rooms: [] }));
    } else if (pathname === "/api/public-rooms/delete") {
      if (req.method !== "POST") {
        res.writeHead(405, { allow: "POST" }).end();
        return;
      }
      if (!websocketOriginAllowed(req.headers.origin, req, allowedOrigins, trustProxy)) {
        res.writeHead(403).end(JSON.stringify({ outcome: "unconfirmed" }));
        return;
      }
      for await (const chunk of req) {
        if (chunk.length === 0) continue;
        res.writeHead(400).end(JSON.stringify({ outcome: "unconfirmed" }));
        return;
      }
      const result = await publicRelay?.eraseGuest(req);
      res.writeHead(result?.status ?? 503).end(JSON.stringify({ outcome: result?.outcome ?? "unconfirmed" }));
    } else {
      res.writeHead(404).end();
    }
  } catch {
    if (!res.headersSent) res.writeHead(503);
    res.end();
  }
});

server.on("upgrade", (req, socket, head) => {
  const path = req.url?.split("?", 1)[0];
  const origin = req.headers.origin;
  const denied = !origin || !websocketOriginAllowed(origin, req, allowedOrigins, trustProxy);
  if (path !== PUBLIC_WS_PATH || !publicRelay?.enabled || denied || !publicRelay.canUpgrade()) {
    const status = path !== PUBLIC_WS_PATH || !publicRelay?.enabled ? "404 Not Found" : denied ? "403 Forbidden" : "503 Service Unavailable";
    socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    return;
  }
  publicRelay.wss.handleUpgrade(req, socket, head, (ws) => publicRelay.wss.emit("connection", ws, req));
});

server.listen(port, "127.0.0.1");

function stop() {
  server.close();
  publicRelay?.close();
}
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
