// Checks forbidden game/system files, shipped melonDS bytes and static PWA delivery.
// Used after each Vite build, or run node scripts/check-dist.mjs [client/dist].
import { createHash } from "node:crypto";
import { existsSync, readdirSync, statSync, readFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";

const FORBIDDEN_EXT = /\.(?:(?:nds|dsi|srl|ids|gba|sav|dsv)(?:\.zip)?|7z)$/i;
const SYSTEM_NAMES = /(^|[\\/])(bios[79]|dsi_bios[79]|biosnds[79]|firmware|fw)\.(bin|rom)$/i;
const DEV_ONLY = /(^|[\\/])emu-lab\.html$|__bench-cores|__fixtures|(^|[\\/])\.cores([\\/]|$)/;
const BENCH_CORE = /^(?:desmume(?:2015)?|melonds-libretro)(?:-[\w-]+)?\.(?:m?js|wasm)$/i;
// Exact sizes of DS BIOS images (ARM9 4 KiB, ARM7 16 KiB) and firmware (256/512 KiB).
const SYSTEM_SIZES = new Set([4096, 16384, 262144, 524288]);

function checkMelonDS(core, files, problems) {
  let source;
  for (const notice of ["COPYING", "THIRD-PARTY-NOTICES.txt", "SOURCE.md"]) {
    const path = join(core, notice);
    const contents = existsSync(path) && statSync(path).isFile() && readFileSync(path, "utf8").trim();
    if (!contents) problems.push(`cores/melonds/${notice}: missing or empty core notice`);
    else if (notice === "SOURCE.md") source = contents;
  }
  if (!source) return;

  // SOURCE.md uses sha256sum output. Reject conflicting entries for one file.
  const hashes = new Map();
  for (const [, hash, name] of source.matchAll(/^([a-f0-9]{64})[ \t]+\*?([^\s]+)[ \t]*\r?$/gim)) {
    const value = hash.toLowerCase();
    hashes.set(name, hashes.has(name) && hashes.get(name) !== value ? null : value);
  }
  for (const file of files) {
    const name = file.replace(/\.(br|gz)$/i, "");
    const expected = hashes.get(name);
    if (!expected) {
      problems.push(`cores/melonds/${file}: missing or conflicting SHA-256 for ${name} in SOURCE.md`);
      continue;
    }
    let bytes = readFileSync(join(core, file));
    try {
      if (/\.br$/i.test(file)) bytes = brotliDecompressSync(bytes);
      else if (/\.gz$/i.test(file)) bytes = gunzipSync(bytes);
    } catch {
      problems.push(`cores/melonds/${file}: invalid compressed core asset`);
      continue;
    }
    if (createHash("sha256").update(bytes).digest("hex") !== expected) {
      problems.push(`cores/melonds/${file}: SHA-256 does not match SOURCE.md`);
    }
  }
}

// Only complete PWA builds have an offline release. Partial emulator distributions
// still receive the same file and corresponding-source checks.
function checkStaticDelivery(dir, problems) {
  if (!existsSync(join(dir, "service-worker.js"))) return;
  const read = (name) => existsSync(join(dir, name)) ? readFileSync(join(dir, name), "utf8") : "";
  const preload = /<script data-console-preload>([\s\S]*?)<\/script>/.exec(read("index.html").replace(/\r\n?/g, "\n"))?.[1];
  const hash = preload && createHash("sha256").update(preload).digest("base64");
  const policy = /^  content-security-policy: (.+)$/im.exec(read("_headers"))?.[1];
  if (!hash || !policy?.split("; ").some((rule) => rule.startsWith("script-src ") && rule.split(" ").includes(`'sha256-${hash}'`))) {
    problems.push("_headers: CSP must authorize the literal console preload");
  }
  if (!/^\/index\.html[ \t]+\/[ \t]+200$/m.test(read("_redirects"))) problems.push("_redirects: offline index.html must return a direct 200");
  if (!existsSync(join(dir, ".assetsignore"))) problems.push(".assetsignore: missing static upload policy");
  const assets = join(dir, "assets");
  if (!existsSync(assets)) return;
  for (const name of readdirSync(assets)) {
    const digest = /-([a-f0-9]{64})\.meshbin$/.exec(name)?.[1];
    if (!digest) continue;
    const rawSize = statSync(join(assets, name)).size;
    for (const [suffix, decode] of [[".br", brotliDecompressSync], [".gz", gunzipSync]]) {
      const file = name + suffix;
      try {
        const bytes = decode(readFileSync(join(assets, file)), { maxOutputLength: rawSize });
        if (createHash("sha256").update(bytes).digest("hex") === digest) continue;
      } catch {
        // A missing, truncated or undecodable sidecar is a release error.
      }
      problems.push(`assets/${file}: missing or differs from the fingerprinted mesh`);
    }
  }
}

export function checkDist(dir) {
  const problems = [];
  const core = join(dir, "cores", "melonds");
  const coreFiles = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      const st = statSync(p);
      if (st.isDirectory()) { walk(p); continue; }
      const rel = relative(dir, p);
      const servedPath = rel.replace(/\.(?:br|gz)$/i, "");
      const servedName = name.replace(/\.(?:br|gz)$/i, "");
      if (p.startsWith(core + sep) && /\.(?:[cm]?js|wasm)$/i.test(servedName)) {
        coreFiles.push(relative(core, p).split(sep).join("/"));
      }
      if (FORBIDDEN_EXT.test(servedName)) problems.push(`${rel}: game ROM/save file`);
      else if (SYSTEM_NAMES.test(servedPath)) problems.push(`${rel}: BIOS/firmware file name`);
      else if (DEV_ONLY.test(servedPath) || BENCH_CORE.test(servedName)) problems.push(`${rel}: dev-only emulator asset`);
      else if (SYSTEM_SIZES.has(st.size) && /\.(bin|rom|dat)$/i.test(name)) problems.push(`${rel}: size matches a DS BIOS/firmware image`);
      else if (st.size >= 0x200 && /\.(bin|dat)$/i.test(name)) {
        // An NDS header has the Nintendo logo CRC 0xCF56 at 0x15C.
        const h = readFileSync(p).subarray(0, 0x160);
        if (h.length >= 0x160 && h.readUInt16LE(0x15c) === 0xcf56) problems.push(`${rel}: contains an NDS ROM header`);
      }
    }
  };
  walk(dir);
  if (coreFiles.length) checkMelonDS(core, coreFiles, problems);
  checkStaticDelivery(dir, problems);
  return problems;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = resolve(process.argv[2] ?? "client/dist");
  const problems = checkDist(dir);
  if (problems.length) {
    console.error(`Distribution check failed in ${dir}:\n  ${problems.join("\n  ")}`);
    process.exit(1);
  }
  console.log(`check-dist: ${dir} passed (forbidden files, packaged core notices/hashes and static delivery)`);
}
