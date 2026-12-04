// The disposable Wrangler binding reaches only the opted-in test relay.
const paths = new Set(["/api/public-rooms", "/api/public-rooms/delete", "/ws/public", "/api/feedback", "/api/feedback/prepare"]);

export default {
  fetch(request, env) {
    const target = new URL(request.url);
    if (!paths.has(target.pathname)) return new Response(null, { status: 404 });
    const upstream = new URL(env.RELAY_ORIGIN);
    if (upstream.protocol !== "http:" || upstream.hostname !== "127.0.0.1" || !upstream.port) {
      throw new Error("The fixture relay must use an explicit IPv4 loopback port");
    }
    target.protocol = upstream.protocol;
    target.host = upstream.host;
    const headers = new Headers(request.headers);
    headers.delete("host");
    return fetch(new Request(target, { method: request.method, headers, body: request.body, redirect: "manual" }));
  },
};
