import { createReadStream, existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join, normalize, resolve } from "node:path";
import { promisify } from "node:util";
import { brotliCompress, constants as zlib, gzip } from "node:zlib";
import { defineConfig, runnerImport, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { REVISION } from "three";
import { GEOMETRY_SERIALIZER_VERSION } from "./src/hardware/models/geometryAsset.ts";
// Plain ESM helper shared with CI (scripts/check-dist.mjs).
import { checkDist } from "../scripts/check-dist.mjs";

const brotli = promisify(brotliCompress);
const compressGzip = promisify(gzip);

function precompress(): Plugin {
  return {
    name: "precompress-assets",
    apply: "build",
    async writeBundle({ dir }, bundle) {
      if (!dir) return;
      await Promise.all(Object.keys(bundle).filter((name) => /\.(?:html|m?js|css|json|svg|webmanifest|meshbin)$/.test(name)).map(async (name) => {
        const file = join(dir, name);
        const source = await readFile(file);
        const binary = name.endsWith(".meshbin");
        const [br, gz] = await Promise.all([
          binary ? brotli(source, { params: { [zlib.BROTLI_PARAM_QUALITY]: 6 } }) : brotli(source),
          compressGzip(source, { level: 9 }),
        ]);
        await Promise.all([writeFile(`${file}.br`, br), writeFile(`${file}.gz`, gz)]);
      }));
    },
    // Public files (emulator cores) are copied outside the bundle: compress them too.
    async closeBundle() {
      const cores = join(here, "dist", "cores");
      if (!existsSync(cores)) return;
      const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
      await Promise.all(walk(cores).filter((f) => /\.(?:wasm|m?js)$/.test(f)).map(async (file) => {
        const source = await readFile(file);
        const [br, gz] = await Promise.all([brotli(source), compressGzip(source, { level: 9 })]);
        await Promise.all([writeFile(`${file}.br`, br), writeFile(`${file}.gz`, gz)]);
      }));
    },
  };
}

const here = fileURLToPath(new URL(".", import.meta.url));
const repo = resolve(here, "..");

function geometrySourceVersion() {
  const root = join(here, "src/hardware");
  const sources = ["dims.ts", "geometry.ts", ...readdirSync(join(root, "models"), { withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.tsx?$/.test(entry.name)).map(({ name }) => `models/${name}`)];
  const hash = createHash("sha256").update(`format:${GEOMETRY_SERIALIZER_VERSION};three:${REVISION}\0`);
  hash.update(readFileSync(join(here, "build/modelGeometry.ts"))).update("\0");
  for (const name of sources.sort()) hash.update(name).update("\0").update(readFileSync(join(root, name))).update("\0");
  return hash.digest("hex").slice(0, 20);
}

const geometrySource = geometrySourceVersion();

function bakeConsoleGeometry(): Plugin {
  let assets: { model: string; bytes: Uint8Array; parts: string[]; digest: string; preview: boolean }[];
  return {
    name: "bake-console-geometry",
    apply: "build",
    async config() {
      const { module: { modelGeometryAssets } } = await runnerImport<typeof import("./build/modelGeometry")>(
        join(here, "build/modelGeometry.ts"), { root: here },
      );
      assets = [false, true].flatMap((preview) => [...modelGeometryAssets(preview)].map((asset) => ({
        ...asset, preview,
        digest: createHash("sha256").update(asset.bytes).digest("hex"),
      })));
      // Fetch decodes Brotli or gzip before yielding chunks, so use the raw byte counts.
      const metadata = Object.fromEntries(assets.filter((asset) => !asset.preview).map(({ model, bytes, parts, digest }) =>
        [model, { size: bytes.byteLength, parts, digest }]));
      const previews = Object.fromEntries(assets.filter((asset) => asset.preview).map(({ model, digest }) => [model, digest]));
      return { define: { __BAKED_GEOMETRY__: JSON.stringify(metadata), __PREVIEW_GEOMETRY__: JSON.stringify(previews) } };
    },
    buildStart() {
      for (const { model, bytes, digest, preview } of assets) {
        this.emitFile({ type: "asset", fileName: `assets/console-${preview ? "preview-" : ""}${model}-${digest}.meshbin`, source: bytes });
      }
    },
  };
}

/**
 * DEV ONLY routes for the emulator lab and benchmark harness:
 *   /__fixtures/roms/<name>.nds  our homebrew test ROMs (tests/fixtures/roms/dist)
 *   /__bench-cores/<id>/<file>   benchmark-only cores (scripts/emu-bench/.cores)
 * `apply: "serve"` keeps them out of production builds entirely.
 */
function emuDevRoutes(): Plugin {
  const roots: Record<string, string> = {
    "/__fixtures/roms/": join(repo, "tests/fixtures/roms/dist"),
    "/__bench-cores/": join(repo, "scripts/emu-bench/.cores"),
  };
  const types: Record<string, string> = { ".mjs": "text/javascript", ".js": "text/javascript", ".wasm": "application/wasm" };
  return {
    name: "emu-dev-routes",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = (req.url ?? "").split("?")[0];
        const prefix = Object.keys(roots).find((p) => url.startsWith(p));
        if (!prefix) return next();
        const root = roots[prefix];
        const file = normalize(join(root, decodeURIComponent(url.slice(prefix.length))));
        if (!file.startsWith(root) || !existsSync(file) || !statSync(file).isFile()) {
          res.statusCode = 404;
          return res.end("not found");
        }
        const ext = file.slice(file.lastIndexOf("."));
        res.setHeader("Content-Type", types[ext] ?? "application/octet-stream");
        res.setHeader("Cache-Control", "no-store");
        createReadStream(file).pipe(res);
      });
    },
  };
}

/** Fail the build if client/dist would ship ROMs, saves, BIOS/firmware or dev-only emulator pages. */
function forbidGameFiles(): Plugin {
  return {
    name: "forbid-game-files",
    apply: "build",
    closeBundle() {
      const dist = resolve(here, "dist");
      const problems: string[] = checkDist(dist);
      if (problems.length) throw new Error(`Forbidden files in client/dist:\n  ${problems.join("\n  ")}`);
    },
  };
}

export default defineConfig({
  plugins: [react(), bakeConsoleGeometry(), precompress(), emuDevRoutes(), forbidGameFiles()],
  server: {
    port: 5173,
    proxy: { "/ws": { target: "ws://localhost:8787", ws: true }, "/health": "http://localhost:8787" },
  },
  build: { target: "es2022", chunkSizeWarningLimit: 1500 },
  // Versions procedural shapes in IndexedDB. Baked shapes use their asset digest.
  define: { __GEOMETRY_SOURCE__: JSON.stringify(geometrySource) },
});
