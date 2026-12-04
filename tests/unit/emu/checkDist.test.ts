import { createHash } from "node:crypto";
import { brotliCompressSync, gzipSync } from "node:zlib";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkDist } from "../../../scripts/check-dist.mjs";

function dist(files: Record<string, Uint8Array | string>) {
  const dir = mkdtempSync(join(tmpdir(), "dist-"));
  for (const [name, data] of Object.entries(files)) {
    mkdirSync(join(dir, name, ".."), { recursive: true });
    writeFileSync(join(dir, name), data);
  }
  return dir;
}

describe("check-dist", () => {
  const bytes = Buffer.from("core fixture");
  const digest = createHash("sha256").update(bytes).digest("hex");
  const core = {
    "cores/melonds/COPYING": "GPL fixture",
    "cores/melonds/THIRD-PARTY-NOTICES.txt": "Third-party notice fixture",
    "cores/melonds/SOURCE.md": `${digest}  melonds.wasm\n`,
    "cores/melonds/melonds.wasm": bytes,
  };

  it("accepts core-free builds and verified core bytes with optional encodings", () => {
    expect(checkDist(dist({ "index.html": "<html>", "assets/melonds-app.js": "x" }))).toEqual([]);
    expect(checkDist(dist({ ...core,
      "cores/melonds/melonds.wasm.gz": gzipSync(bytes),
      "cores/melonds/melonds.wasm.br": brotliCompressSync(bytes),
    }))).toEqual([]);
  });

  it("reports missing notices, unlisted modules and stale core bytes", () => {
    const problems = checkDist(dist({ ...core,
      "cores/melonds/COPYING": " ",
      "cores/melonds/melonds-simd.mjs": "new unlisted build",
      "cores/melonds/melonds.wasm": "changed",
      "cores/melonds/melonds.wasm.br": brotliCompressSync(Buffer.from("stale")),
    }));
    expect(problems).toHaveLength(4);
    expect(problems).toEqual(expect.arrayContaining([
      expect.stringContaining("COPYING: missing or empty"),
      expect.stringContaining("melonds-simd.mjs: missing or conflicting SHA-256"),
      expect.stringContaining("melonds.wasm: SHA-256 does not match"),
      expect.stringContaining("melonds.wasm.br: SHA-256 does not match"),
    ]));
    expect(checkDist(dist({ "cores/melonds/melonds-simd.mjs.gz": gzipSync(bytes) }))).toHaveLength(3);
  });

  it("rejects a stale preload policy and missing or incorrect mesh representations in the PWA", () => {
    const name = `assets/console-lite-${digest}.meshbin`;
    const problems = checkDist(dist({
      "index.html": "<script data-console-preload>ready()</script>",
      "service-worker.js": "// fixture",
      "_headers": "/*\n  content-security-policy: script-src 'self'\n",
      [name]: bytes, [name + ".gz"]: gzipSync("incorrect"),
    }));
    expect(problems).toEqual(expect.arrayContaining([
      expect.stringContaining("_headers: CSP"), expect.stringContaining(".assetsignore: missing"),
      expect.stringContaining("_redirects: offline index.html"),
      expect.stringContaining(name + ".br"), expect.stringContaining(name + ".gz"),
    ]));
  });

  it("rejects ROMs, saves, BIOS/firmware and dev-only pages", () => {
    const header = new Uint8Array(0x200);
    header[0x15c] = 0x56;
    header[0x15d] = 0xcf;
    const problems = checkDist(dist({
      "game.nds": "x",
      "x/save.dsv": "x",
      "bios7.bin": "x",
      "blob.bin": new Uint8Array(16384),
      "renamed.dat": header,
      "emu-lab.html": "x",
    }));
    expect(problems).toHaveLength(6);
  });

  it("flags GBA files, benchmark cores and precompressed prohibited assets", () => {
    const problems = checkDist(dist({
      "public/demo.gba.zip": "x",
      "assets/homebrew.nds.br": "x",
      "firmware.bin.gz": "x",
      "assets/desmume2015-uploadHash.wasm.br": "x",
      "emu-lab.html.gz": "x",
    }));
    expect(problems).toHaveLength(5);
  });
});
