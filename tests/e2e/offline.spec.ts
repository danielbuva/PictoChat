import { expect, test, type Page } from "@playwright/test";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
const dist = new URL("../../client/dist/", import.meta.url);

async function cachedAssets(page: Page) {
  return page.evaluate(async () => {
    const names = (await caches.keys()).filter((name) => name.startsWith("pictochat:offline:"));
    const entries = await Promise.all(names.map(async (name) => (await (await caches.open(name)).keys()).map((r) => new URL(r.url).pathname)));
    return entries.flat();
  });
}

async function seedView(page: Page, view: "3d" | "flat") {
  await page.addInitScript((view) => {
    if (!localStorage.getItem("pictochat:v1")) localStorage.setItem("pictochat:v1", JSON.stringify({ state: { view }, version: 4 }));
  }, view);
}

async function ready(page: Page) {
  await expect.poll(() => page.evaluate(async () => Boolean((await navigator.serviceWorker.getRegistration())?.active))).toBe(true);
}

test("flat view opens offline without warming 3D or game files", async ({ context, page, request }) => {
  const manifest = await request.get("/app.webmanifest");
  expect(manifest.headers()["content-type"]).toBe("application/manifest+json");
  expect(await manifest.json()).toMatchObject({ start_url: "./", display: "standalone", icons: [{ sizes: "192x192" }, { sizes: "512x512" }] });
  expect((await request.get("/assets/removed-release.js")).status()).toBe(404);
  expect((await request.get("/service-worker.js")).headers()["cache-control"]).toBe("no-cache");

  await seedView(page, "flat");
  await page.goto("/?s=OFFLINE");
  await ready(page);
  const assets = await cachedAssets(page);
  expect(assets).toContain("/index.html");
  expect(assets.every((name) => !/Stage-|three\.|\.worker-|\.meshbin|\.wasm|\/cores\//.test(name))).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator(".flat-screen")).toHaveCount(2);
  await expect(page.getByTestId("session-code")).toHaveText("OFFLINE");
  await page.getByTestId("games-chip").click();
  await expect(page.getByRole("dialog", { name: "Your game cards" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Import game…" })).toBeVisible();
});

test("warms the first and newly displayed 3D models for a disconnected reload", async ({ context, page }) => {
  // Chromium's software renderer compiles shaders again after the reload.
  test.setTimeout(100_000);
  await seedView(page, "3d");
  await page.goto("/");
  await expect(page.locator(".startup-scene.live")).toBeAttached({ timeout: 40_000 });
  await expect.poll(async () => (await cachedAssets(page)).some((name) => /\/console-lite-\w+\.meshbin$/.test(name)), { timeout: 15_000 }).toBe(true);
  await expect.poll(async () => (await cachedAssets(page)).some((name) => /\/Stage-[\w-]+\.js$/.test(name))).toBe(true);
  const assets = await cachedAssets(page);
  expect(assets.filter((name) => name.endsWith(".meshbin"))).toEqual([expect.stringMatching(/\/console-lite-\w+\.meshbin$/)]);
  expect(assets.some((name) => name.includes("/cores/"))).toBe(false);

  // The first document has no controller yet. Its worker can cache the mesh
  // separately, so wait for the complete released scene, including its modules.
  expect(await page.evaluate(() => navigator.serviceWorker.controller)).toBeNull();
  await page.getByLabel("Console model").selectOption("phat");
  const script = await readFile(new URL("service-worker.js", dist), "utf8");
  const data = script.match(/^const RELEASE = (.*);$/m)?.[1];
  if (!data) throw new Error("Missing offline release data");
  const scene = JSON.parse(data).scenes.phat as { shared: string[]; final: string };
  const selected = [...scene.shared, scene.final].map((path) => `/${path}`);
  const meshbin = selected.find((name) => /\/console-phat-\w+\.meshbin$/.test(name));
  if (!meshbin) throw new Error("Missing Original DS geometry in the offline release");
  await expect.poll(async () => {
    const cached = new Set(await cachedAssets(page));
    return selected.filter((asset) => !cached.has(asset));
  }, { timeout: 40_000 }).toEqual([]);

  await context.setOffline(true);
  await page.reload();
  await expect(page.locator(".startup-scene.live")).toBeAttached({ timeout: 40_000 });
  await expect(page.getByLabel("Console model")).toHaveValue("phat");
  expect(await page.evaluate(async (path) => (await (await fetch(path)).arrayBuffer()).byteLength, meshbin)).toBeGreaterThan(0);
});

test("a staged release keeps old tabs on their own shell and assets", async ({ browser }) => {
  // The real output plus a second shell with a renamed entry simulate two
  // atomic deployments on the same origin without rebuilding inside the test.
  const htmlA = await readFile(new URL("index.html", dist), "utf8");
  const workerA = await readFile(new URL("service-worker.js", dist), "utf8");
  const entryA = htmlA.match(/<script type="module"[^>]*src="\/([^"\n]+)"/)?.[1];
  if (!entryA) throw new Error("Missing app entry");
  const entryB = entryA.replace(/\.js$/, "-next.js");
  const htmlB = htmlA.replace(entryA, entryB);
  const hash = (html: string) => createHash("sha256").update(html).digest("base64");
  const workerB = workerA.replace(/const VERSION = "[^"]+"/, 'const VERSION = "test-release-next"')
    .replaceAll(entryA, entryB).replace(hash(htmlA), hash(htmlB));
  let update = false;
  const types = { js: "text/javascript", css: "text/css", html: "text/html", png: "image/png", webmanifest: "application/manifest+json" };
  const server = createServer((request, response) => {
    const path = new URL(request.url!, "http://localhost").pathname.slice(1) || "index.html";
    const data = path === "index.html" ? (update ? htmlB : htmlA)
      : path === "service-worker.js" ? (update ? workerB : workerA) : null;
    const type = types[path.split(".").at(-1) as keyof typeof types];
    if ((update && path === entryA) || !type) {
      response.writeHead(404).end();
      return;
    }
    const send = (bytes: Buffer | string) => response.writeHead(200, { "content-type": type, "cache-control": "no-store" }).end(bytes);
    if (data) send(data);
    else void readFile(new URL(path === entryB ? entryA : path, dist)).then(send, () => response.writeHead(404).end());
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing test server port");
  const url = `http://127.0.0.1:${address.port}/`;
  const context = await browser.newContext();
  try {
    const old = await context.newPage();
    await seedView(old, "flat");
    await old.goto(url);
    await ready(old);
    await old.reload();
    await expect.poll(() => old.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);

    update = true;
    await old.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.update());
    await expect(old.getByRole("status")).toHaveText(/Update ready/);
    await old.reload();
    await expect(old.locator('script[type="module"]')).toHaveAttribute("src", `/${entryA}`);
    await expect(old.locator(".flat-screen")).toHaveCount(2);
    expect(await old.evaluate(async (entry) => (await fetch(`/${entry}`)).ok, entryA)).toBe(true);
    await old.close();

    await expect.poll(async () => {
      const next = await context.newPage();
      try {
        await next.goto(url);
        return await next.locator('script[type="module"]').getAttribute("src");
      } finally {
        await next.close();
      }
    }).toBe(`/${entryB}`);
    const cached = await context.newPage();
    await context.setOffline(true);
    await cached.goto(url);
    await expect(cached.locator('script[type="module"]')).toHaveAttribute("src", `/${entryB}`);
    await expect(cached.locator(".flat-screen")).toHaveCount(2);
    expect(await cachedAssets(cached)).not.toContain(`/${entryA}`);
  } finally {
    await context.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
