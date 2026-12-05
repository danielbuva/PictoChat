import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";

type Release = {
  shell: string[];
  scenes: { lite: { shared: string[]; low: string } };
  emulator: string[];
  cores: { standard: string[] };
  files: Record<string, string>;
};

/** Serve two versions under one scope, with a distinct entry and 3D asset URL. */
export async function stagedRelease(dist: URL, preview = false) {
  const htmlA = await readFile(new URL("index.html", dist), "utf8");
  const worker = await readFile(new URL("service-worker.js", dist), "utf8");
  const workerA = preview ? worker.replace(
    String.raw`/^dualscreen-space-preview\.[^.]+\.workers\.dev$/`, String.raw`/^127\.0\.0\.1$/`,
  ) : worker;
  if (preview && workerA === worker) throw new Error("Missing preview origin check");
  const entryA = htmlA.match(/<script type="module"[^>]*src="\/([^"\n]+)"/)?.[1];
  const releaseData = workerA.match(/^const RELEASE = (.*);$/m)?.[1];
  if (!entryA || !releaseData) throw new Error("Missing offline release assets");
  const initial = JSON.parse(releaseData) as Release;
  const stageA = initial.scenes.lite.shared.find((path) => /^assets\/Stage-/.test(path));
  if (!stageA) throw new Error("Missing released 3D module");
  const rename = (path: string) => path.replace(/-[\w-]{8}\.js$/, "-NextTest.js");
  const entryB = rename(entryA);
  const stageB = rename(stageA);
  if (entryA === entryB || stageA === stageB) throw new Error("Missing hashed release asset names");
  const base = (path: string) => path.split("/").at(-1)!;
  const rewrite = (text: string) => text
    .replaceAll(base(entryA), base(entryB))
    .replaceAll(base(stageA), base(stageB));
  const next = JSON.parse(rewrite(releaseData)) as Release;
  const changed = new Map([[entryB, entryA], [stageB, stageA]]);
  async function bytes(path: string, update: boolean) {
    const source = await readFile(new URL(update ? (changed.get(path) ?? path) : path, dist));
    return update && /\.(?:html|js|mjs)$/.test(path) ? Buffer.from(rewrite(source.toString("utf8"))) : source;
  }
  for (const path of next.shell) {
    next.files[path] = `sha256-${createHash("sha256").update(await bytes(path, true)).digest("base64")}`;
  }
  const workerB = workerA.replace(/^const VERSION = .*;$/m, 'const VERSION = "test-release-next";')
    .replace(releaseData, JSON.stringify(next));
  let update = false;
  let stageRequested = false;
  let stage = Promise.withResolvers<number>();
  const types: Record<string, string> = {
    js: "text/javascript", mjs: "text/javascript", css: "text/css", html: "text/html",
    png: "image/png", webmanifest: "application/manifest+json", webp: "image/webp",
    meshbin: "application/octet-stream", wasm: "application/wasm",
  };
  const server = createServer(async (request, response) => {
    const path = new URL(request.url!, "http://localhost").pathname.slice(1) || "index.html";
    const type = types[path.split(".").at(-1)!];
    if (!type || (update && (path === entryA || path === stageA))) {
      response.writeHead(404).end();
      return;
    }
    try {
      if (path === stageB) {
        stageRequested = true;
        const status = await stage.promise;
        if (status !== 200) {
          response.writeHead(status).end();
          return;
        }
      }
      const body = path === "service-worker.js" ? (update ? workerB : workerA) : await bytes(path, update);
      if (!response.destroyed) response.writeHead(200, { "content-type": type, "cache-control": "no-store" }).end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing test server port");
  return {
    url: `http://127.0.0.1:${address.port}/`, entryA, entryB, stageB,
    lowScene: [...initial.scenes.lite.shared, initial.scenes.lite.low].map((path) => `/${path}`),
    oldCore: [...initial.emulator, ...initial.cores.standard].map((path) => `/${path}`),
    newCore: [...next.emulator, ...next.cores.standard].map((path) => `/${path}`),
    publish() { update = true; },
    stageRequested: () => stageRequested,
    releaseStage: (status = 200) => stage.resolve(status),
    holdStage() {
      stage = Promise.withResolvers<number>();
      stageRequested = false;
    },
    async close() {
      stage.resolve(503);
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
