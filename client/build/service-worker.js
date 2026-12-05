/* VERSION and RELEASE are generated from the production bundle. */
const scope = self.registration.scope;
const prefix = `dualscreen:offline:${scope}:`;
const cacheName = prefix + VERSION;
const isPreview = /^dualscreen-space-preview\.[^.]+\.workers\.dev$/.test(new URL(scope).hostname);
const fileUrl = (path) => new URL(path, scope).href;
const find = (cache, path) => cache.match(fileUrl(path), { ignoreVary: true });
const inventoryPath = "_offline-inventory";
const groups = Object.fromEntries([
  ["controller", RELEASE.controller],
  ...Object.entries(RELEASE.scenes).flatMap(([model, { shared, low, final }]) => [
    [model + "/low", [...shared, low]], [model + "/final", [...shared, final]],
  ]),
  ...Object.entries(RELEASE.cores).map(([variant, paths]) => [variant, [...RELEASE.emulator, ...paths]]),
]);

// Earlier releases have no inventory. Compare their hashed asset families.
const family = (path) => path.replace(/-(?:[\w-]{8}|[a-f\d]{64})(?=\.[a-z]+$)/, "");

async function retainedAssets() {
  const files = new Set();
  for (const name of await caches.keys()) {
    if (!name.startsWith(prefix) || name === cacheName) continue;
    const cache = await caches.open(name);
    const record = await find(cache, inventoryPath);
    const inventory = await record?.json().catch(() => null);
    const paths = (await cache.keys()).map(({ url }) => url.slice(scope.length));
    const cached = new Set(inventory ? paths : paths.map(family));
    for (const [key, group] of Object.entries(groups)) {
      const previous = inventory ? inventory[key] : group.map(family);
      if (Array.isArray(previous) && previous.length && previous.every((path) => cached.has(path))) {
        group.forEach((path) => files.add(path));
      }
    }
  }
  return [...files];
}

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
      // A waiting worker is ready to activate with the existing offline features.
      await warmCache(await retainedAssets());
      await cache.put(fileUrl(inventoryPath), new Response(JSON.stringify(groups)));
      if (isPreview) await self.skipWaiting();
    } catch (error) {
      await caches.delete(cacheName);
      throw error;
    }
  })());
});

self.addEventListener("activate", (event) => {
  // Keep the previous preview bundle for tabs still running it. Production
  // continues to wait until those tabs finish before switching versions.
  event.waitUntil(caches.keys().then((names) => {
    const older = names.filter((name) => name.startsWith(prefix) && name !== cacheName);
    if (isPreview) older.pop();
    return Promise.all(older.map((name) => caches.delete(name)));
  }));
});

self.addEventListener("message", (event) => {
  const message = event.data;
  if (!message || !event.source?.url?.startsWith(scope)) return;
  const key = message.type === "warm-controller" ? "controller" : message.type === "warm-console" && Object.hasOwn(RELEASE.scenes, message.model)
    ? message.model + (message.detail === "low" ? "/low" : "/final")
    : message.type === "warm-emulator" && Object.hasOwn(RELEASE.cores, message.variant) ? message.variant : "";
  if (!key) return;
  event.waitUntil(warmCache(groups[key]).catch(() => {}));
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
  if (!navigation && (url.search || !Object.hasOwn(RELEASE.files, path))) {
    if (isPreview && !url.search && path.startsWith("assets/")) {
      event.respondWith(caches.match(request, { ignoreVary: true }).then((asset) => asset ?? fetch(request)));
    }
    return;
  }
  const pending = serve(navigation ? "index.html" : path);
  event.respondWith(pending.then(({ response }) => response, () => navigation
    ? new Response("This release is unavailable offline. Reconnect to load DualScreen Space.", {
      status: 503, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
    }) : Response.error()));
  event.waitUntil(pending.then(({ stored }) => stored, () => {}));
});
