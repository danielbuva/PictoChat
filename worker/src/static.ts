import { staticEncodings } from "../../shared/src/staticEncoding";

type Assets = { fetch(request: Request): Promise<Response> };
const meshPath = /^\/assets\/console-(?:preview-)?(?:lite|phat|dsi|dsixl)-[a-f0-9]{64}\.meshbin$/;

function unavailable(status: number, extra?: Record<string, string>) {
  return new Response(null, { status, headers: { "cache-control": "no-store", vary: "Accept-Encoding", ...extra } });
}

/** Serve the immutable mesh bytes, using the browser's original accepted representations. */
export async function serveMesh(request: Request, assets: Assets): Promise<Response> {
  const url = new URL(request.url);
  if (!meshPath.test(url.pathname)) return unavailable(404);
  if (request.method !== "GET" && request.method !== "HEAD") return unavailable(405, { allow: "GET, HEAD" });

  const cf = (request as Request & { cf?: { clientAcceptEncoding?: string | null } }).cf;
  const encodings = staticEncodings(cf?.clientAcceptEncoding ?? request.headers.get("accept-encoding"));
  const path = url.pathname;
  for (const { encoding, suffix } of encodings) {
    url.pathname = path + suffix;
    // Geometry downloads always expect a whole decoded file. Preserve validators,
    // but ignore byte ranges and prevent a second encoding of the stored sidecar.
    const headers = new Headers({ "accept-encoding": "identity" });
    const validator = request.headers.get("if-none-match");
    if (validator) headers.set("if-none-match", validator);
    const asset = await assets.fetch(new Request(url, { method: request.method, headers, redirect: "manual" }));
    if (asset.status === 404 || (asset.status === 200 && asset.headers.get("content-type")?.startsWith("text/html"))) {
      await asset.body?.cancel();
      continue;
    }
    if (asset.status !== 200 && asset.status !== 304) return unavailable(asset.status);
    const outgoing = new Headers(asset.headers);
    outgoing.set("content-type", "application/octet-stream");
    outgoing.set("cache-control", "public, max-age=31536000, immutable, no-transform");
    outgoing.set("vary", "Accept-Encoding");
    outgoing.set("x-content-type-options", "nosniff");
    if (encoding) outgoing.set("content-encoding", encoding);
    else outgoing.delete("content-encoding");
    const init = { status: asset.status, headers: outgoing, encodeBody: "manual" as const };
    return new Response(request.method === "HEAD" || asset.status === 304 ? null : asset.body, init);
  }
  return unavailable(encodings.some(({ encoding }) => !encoding) ? 404 : 406);
}
