import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isHttpHost } from "./origin";
import { ANALYTICS_ORIGIN, ANALYTICS_PATH } from "../../shared/src/webAnalytics";

export function staticSecurityHeaders(directory: string, socketUrl?: string, analytics = false) {
  const index = join(directory, "index.html");
  const preload = existsSync(index) && /<script data-console-preload>([\s\S]*?)<\/script>/
    .exec(readFileSync(index, "utf8").replace(/\r\n?/g, "\n"))?.[1];
  const hash = preload ? ` 'sha256-${createHash("sha256").update(preload).digest("base64")}'` : "";
  const externalSocket = socketUrl ? new URL(socketUrl) : undefined;
  if (externalSocket && externalSocket.protocol !== "ws:" && externalSocket.protocol !== "wss:") {
    throw new Error("WS_CONNECT_URL must use ws: or wss:");
  }

  return (host: string | undefined) => {
    // Older Safari does not always treat WebSockets on the page's host as 'self'.
    const sockets = isHttpHost(host) ? ` ws://${host} wss://${host}` : "";
    const external = externalSocket ? ` ${externalSocket.origin}` : "";
    return {
      "content-security-policy": [
        "default-src 'none'",
        `script-src 'self' 'wasm-unsafe-eval'${hash}`,
        "style-src 'self'",
        "img-src 'self' data: blob:",
        `connect-src 'self'${sockets}${external}`,
        "worker-src 'self'",
        "manifest-src 'self'",
        ...(analytics ? [`frame-src ${ANALYTICS_ORIGIN}${ANALYTICS_PATH}`] : []),
        "base-uri 'none'",
        "frame-ancestors 'none'",
        "form-action 'none'",
      ].join("; "),
      "x-content-type-options": "nosniff",
      "x-frame-options": "DENY",
      "cross-origin-resource-policy": "same-origin",
      "permissions-policy": "geolocation=(), payment=(), usb=()",
      // Keep session codes and room names out of subresource referrers.
      "referrer-policy": "strict-origin",
    };
  };
}
