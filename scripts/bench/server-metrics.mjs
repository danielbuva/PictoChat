import { Server } from "node:http";

// Keep the benchmark listener local, including where wildcard binds are denied.
const listen = Server.prototype.listen;
Server.prototype.listen = function (port, ...options) {
  if (port === Number(process.env.PORT) && typeof options[0] !== "string") {
    Server.prototype.listen = listen;
    return listen.call(this, port, "127.0.0.1", ...options);
  }
  return listen.call(this, port, ...options);
};

// Preloaded only in the benchmark's server child. Sample that process directly
// over IPC so CPU excludes Chromium and the WebSocket load generator.
process.on("message", (request) => {
  if (request !== "benchmark-sample") return;
  process.send?.({
    rssBytes: process.memoryUsage.rss(),
    cpuUs: process.cpuUsage(),
    nowMs: performance.now(),
  });
});
process.channel?.unref();
