import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { brotliCompress, gzip } from "node:zlib";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

const brotli = promisify(brotliCompress);
const compressGzip = promisify(gzip);

function precompress(): Plugin {
  return {
    name: "precompress-assets",
    apply: "build",
    async writeBundle({ dir }, bundle) {
      if (!dir) return;
      await Promise.all(Object.keys(bundle).filter((name) => /\.(?:html|m?js|css|json|svg|webmanifest)$/.test(name)).map(async (name) => {
        const file = join(dir, name);
        const source = await readFile(file);
        const [br, gz] = await Promise.all([brotli(source), compressGzip(source, { level: 9 })]);
        await Promise.all([writeFile(`${file}.br`, br), writeFile(`${file}.gz`, gz)]);
      }));
    },
  };
}

export default defineConfig({
  plugins: [react(), precompress()],
  server: {
    port: 5173,
    proxy: { "/ws": { target: "ws://localhost:8787", ws: true }, "/health": "http://localhost:8787" },
  },
  build: { target: "es2022", chunkSizeWarningLimit: 1500 },
});
