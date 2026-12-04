import childProcess from "node:child_process";
import { basename } from "node:path";

// Convex CLI 1.46.0 exposes the ports but leaves the native backend's listen
// interface at its wildcard default. This preload runs only in that CLI child.
const spawn = childProcess.spawn;
childProcess.spawn = function (file, args, options) {
  if (/^convex-local-backend(?:\.exe)?$/.test(basename(file))) {
    return spawn.call(this, file, ["--interface", "127.0.0.1", "--disable-beacon", ...args], {
      ...options, env: { ...options.env, SENTRY_DSN: "" },
    });
  }
  return spawn.apply(this, arguments);
};

// For a cached binary, keep the verification CLI offline apart from localhost.
const cachedVersion = process.env.DUALSCREEN_CONVEX_CACHED_VERSION;
if (cachedVersion) {
  const nativeFetch = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.href === "https://version.convex.dev/v1/local_backend_version" && (!init?.method || init.method === "GET")) {
      return Promise.resolve(Response.json({ version: cachedVersion }));
    }
    if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)) {
      return Promise.reject(new Error("This fixture only uses a cached backend and loopback requests"));
    }
    return nativeFetch(input, init);
  };
}
