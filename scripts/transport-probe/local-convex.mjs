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
