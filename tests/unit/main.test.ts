import { EventEmitter, once } from "node:events";
import { Readable, Writable } from "node:stream";
import type { RequestListener } from "node:http";
import { beforeAll, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  request: undefined as RequestListener | undefined,
  wss: undefined as (EventEmitter & { clients: Set<unknown> }) | undefined,
  stream: undefined as Readable | undefined,
}));

vi.mock("ws", () => ({
  WebSocketServer: class extends EventEmitter {
    clients = new Set();
    constructor() {
      super();
      mocks.wss = this;
    }
  },
}));

vi.mock("node:http", () => ({
  createServer: (request: RequestListener) => {
    mocks.request = request;
    return Object.assign(new EventEmitter(), { listen() {} });
  },
}));

vi.mock("node:fs", () => ({
  existsSync: () => true,
  readFileSync: () => "<!doctype html>",
  statSync: () => ({ isDirectory: () => false }),
  createReadStream: () => mocks.stream,
}));

beforeAll(async () => {
  vi.stubEnv("MAX_CONNECTIONS", "1");
  vi.stubEnv("MAX_CONN_PER_IP", "0");
  vi.stubEnv("TRUST_PROXY", "fly");
  const existing = { SIGTERM: process.listeners("SIGTERM"), SIGINT: process.listeners("SIGINT") };
  try {
    await import("../../server/src/main");
  } finally {
    vi.unstubAllEnvs();
    for (const signal of ["SIGTERM", "SIGINT"] as const) {
      for (const listener of process.listeners(signal)) {
        if (!existing[signal].includes(listener)) process.removeListener(signal, listener);
      }
    }
  }
});

it.each([
  { limit: "global", size: 2, code: 1013 },
  { limit: "per-IP", size: 1, code: 1008 },
])("handles socket errors while closing a connection rejected by the $limit limit", ({ size, code }) => {
  const ws = Object.assign(new EventEmitter(), { close: vi.fn() });
  const wss = mocks.wss!;
  wss.clients = new Set(Array.from({ length: size }, () => ({})));
  wss.emit("connection", ws, { headers: { "fly-client-ip": "192.0.2.1" }, socket: {} });
  expect(ws.close).toHaveBeenCalledWith(code, expect.any(String));
  expect(() => ws.emit("error", new Error("receiver error during close"))).not.toThrow();
});

it("destroys a static file reader when the response is aborted", async () => {
  const source = new Readable({
    read() {
      this.push(Buffer.alloc(64 * 1024));
    },
  });
  mocks.stream = source;
  const response = Object.assign(
    new Writable({
      write(_chunk, _encoding, _done) {
        this.destroy();
      },
    }),
    { writeHead: vi.fn() },
  );
  const closed = once(response, "close");
  try {
    mocks.request!({ url: "/assets/file.js", method: "GET" } as never, response as never);
    await closed;
    expect(source.destroyed).toBe(true);
  } finally {
    source.destroy();
  }
});
