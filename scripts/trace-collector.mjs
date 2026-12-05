#!/usr/bin/env node
// LAN debugging: serves a VITE_INPUT_TRACE=1 build by proxying a local server (default :8951),
// and saves "Send trace" posts (same origin, /__trace) as timestamped files.
// Usage: node scripts/trace-collector.mjs [outDir]   then open http://<lan-ip>:8952/?trace=on
import { createServer, request } from "node:http";
import { connect } from "node:net";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const out = resolve(process.argv[2] ?? ".traces");
const port = Number(process.env.TRACE_PORT ?? 8952);
const upstream = Number(process.env.TRACE_UPSTREAM ?? 8951);
const limit = 8 * 1024 * 1024;
mkdirSync(out, { recursive: true });

function format({ env, entries }) {
  const lines = [`# ${new Date().toISOString()}`, JSON.stringify(env), ""];
  for (const [ms, kind, data] of entries) lines.push(`${String(ms).padStart(8)}ms ${kind}${data ? " " + JSON.stringify(data) : ""}`);
  return lines.join("\n") + "\n";
}

function collect(req, res) {
  const chunks = [];
  let size = 0;
  req.on("data", (chunk) => {
    size += chunk.length;
    if (size > limit) req.destroy();
    else chunks.push(chunk);
  });
  req.on("end", () => {
    try {
      const trace = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      const file = join(out, `trace-${new Date().toISOString().replace(/[:.]/g, "-")}.log`);
      writeFileSync(file, format(trace));
      console.log(`trace ${trace.entries.length} entries -> ${file}`);
      res.writeHead(200).end("ok");
    } catch (error) {
      res.writeHead(400).end(String(error));
    }
  });
}

const server = createServer((req, res) => {
  if (req.method === "POST" && req.url === "/__trace") return collect(req, res);
  const forward = request({ host: "127.0.0.1", port: upstream, method: req.method, path: req.url, headers: req.headers }, (answer) => {
    res.writeHead(answer.statusCode ?? 502, answer.headers);
    answer.pipe(res);
  });
  forward.on("error", (error) => res.writeHead(502).end(String(error)));
  req.pipe(forward);
});

// WebSockets: replay the upgrade request upstream, then splice the sockets.
server.on("upgrade", (req, socket, head) => {
  const who = `${socket.remoteAddress} ${String(req.headers["user-agent"]).slice(0, 60)}`;
  const started = Date.now();
  console.log(`ws upgrade from ${who} ext=${req.headers["sec-websocket-extensions"] ?? "-"} proto=${req.headers["sec-websocket-protocol"] ?? "-"}`);
  socket.on("close", () => console.log(`ws closed ${socket.remoteAddress} after ${Date.now() - started}ms, ${socket.bytesWritten}B to client, ${socket.bytesRead}B from client`));
  const target = connect(upstream, "127.0.0.1", () => {
    target.once("data", (chunk) => console.log(`ws upstream answered: ${chunk.toString("latin1").split("\r\n").slice(0, 6).join(" | ")}`));
    const headers = Object.entries(req.headers).map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(", ") : v}`);
    target.write([`${req.method} ${req.url} HTTP/1.1`, ...headers, "", ""].join("\r\n"));
    if (head.length) target.write(head);
    target.pipe(socket).pipe(target);
  });
  const close = () => { target.destroy(); socket.destroy(); };
  target.on("error", close);
  socket.on("error", close);
});

server.listen(port, "0.0.0.0", () => console.log(`trace proxy :${port} -> :${upstream}, traces in ${out}`));
