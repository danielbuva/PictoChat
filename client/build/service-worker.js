/* VERSION and RELEASE are generated from the production bundle. */
const scope = self.registration.scope;
const prefix = `pictochat:offline:${scope}:`;
const cacheName = prefix + VERSION;
const fileUrl = (path) => new URL(path, scope).href;
const find = (cache, path) => cache.match(fileUrl(path), { ignoreVary: true });

function assetRequest(path) {
  return new Request(fileUrl(path), {
    mode: "same-origin",
    credentials: "omit",
    redirect: "error",
    integrity: RELEASE.files[path],
  });
}

async function fetchAsset(path) {
  const response = await fetch(assetRequest(path));
  const html = response.headers.get("content-type")?.startsWith("text/html");
  if (response.status !== 200 || Boolean(html) !== (path === "index.html")) {
    throw new Error(`Missing release asset ${path}`);
  }
  return response;
}

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    try {
      await cache.addAll(RELEASE.shell.map(assetRequest));
    } catch (error) {
      await caches.delete(cacheName);
      throw error;
    }
  })());
});

self.addEventListener("activate", (event) => {
  // The browser waits for old tabs to close before activating this worker.
  // Leave any already-loaded, uncontrolled document in its original release.
  event.waitUntil(caches.keys().then((names) => Promise.all(names
    .filter((name) => name.startsWith(prefix) && name !== cacheName)
    .map((name) => caches.delete(name)))));
});

self.addEventListener("message", (event) => {
  const message = event.data;
  if (!message || !event.source?.url?.startsWith(scope)) return;
  const model = message.type === "warm-console" && Object.hasOwn(RELEASE.scenes, message.model) && RELEASE.scenes[message.model];
  const selected = model ? [...model.shared, message.detail === "low" ? model.low : model.final]
    : message.type === "warm-emulator" && Object.hasOwn(RELEASE.cores, message.variant) ? [...RELEASE.emulator, ...RELEASE.cores[message.variant]]
      : null;
  if (!selected) return;
  event.waitUntil(warmCache(selected).catch(() => {}));
});

async function warmCache(files) {
  const cache = await caches.open(cacheName);
  const store = async (path) => {
    if (!await find(cache, path)) await cache.put(fileUrl(path), await fetchAsset(path));
  };
  const geometry = files.find((path) => path.endsWith(".meshbin"));
  // Keep the code ahead of geometry so a completed background shape cache
  // also has the matching modules for an offline launch.
  await Promise.all(files.filter((path) => path !== geometry).map(store));
  if (geometry) await store(geometry);
}

async function serve(path) {
  const cache = await caches.open(cacheName).catch(() => undefined);
  const cached = cache && await find(cache, path).catch(() => undefined);
  if (cached) return { response: cached };
  const response = await fetchAsset(path);
  // Pass geometry through as a stream while the cache consumes a clone.
  const stored = cache?.put(fileUrl(path), response.clone()).catch(() => {});
  return { response, stored };
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || !request.url.startsWith(scope) || request.headers.has("range")) return;
  const url = new URL(request.url);
  const path = url.origin.concat(url.pathname).slice(scope.length);
  const navigation = request.mode === "navigate" && (!path || path === "index.html");
  if (!navigation && (url.search || !Object.hasOwn(RELEASE.files, path))) return;
  const pending = serve(navigation ? "index.html" : path);
  event.respondWith(pending.then(({ response }) => response, () => navigation
    ? new Response("This release is unavailable offline. Reconnect to load PictoChat.", {
      status: 503, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
    }) : Response.error()));
  event.waitUntil(pending.then(({ stored }) => stored, () => {}));
});
