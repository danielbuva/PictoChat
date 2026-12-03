// Fails if a build output contains game ROMs, saves, BIOS/firmware images or
// dev-only emulator pages. Used by vite.config.ts after every build and
// runnable on its own: node scripts/check-dist.mjs [client/dist]
import { readdirSync, statSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const FORBIDDEN_EXT = /\.(?:(?:nds|dsi|srl|ids|gba|sav|dsv)(?:\.zip)?|7z)$/i;
const SYSTEM_NAMES = /(^|[\\/])(bios[79]|dsi_bios[79]|biosnds[79]|firmware|fw)\.(bin|rom)$/i;
const DEV_ONLY = /(^|[\\/])emu-lab\.html$|__bench-cores|__fixtures|(^|[\\/])\.cores([\\/]|$)/;
const BENCH_CORE = /^(?:desmume(?:2015)?|melonds-libretro)(?:-[\w-]+)?\.(?:m?js|wasm)$/i;
// Exact sizes of DS BIOS images (ARM9 4 KiB, ARM7 16 KiB) and firmware (256/512 KiB).
const SYSTEM_SIZES = new Set([4096, 16384, 262144, 524288]);

export function checkDist(dir) {
  const problems = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      const st = statSync(p);
      if (st.isDirectory()) { walk(p); continue; }
      const rel = relative(dir, p);
      const servedPath = rel.replace(/\.(?:br|gz)$/i, "");
      const servedName = name.replace(/\.(?:br|gz)$/i, "");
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
  return problems;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dir = resolve(process.argv[2] ?? "client/dist");
  const problems = checkDist(dir);
  if (problems.length) {
    console.error(`Forbidden files in ${dir}:\n  ${problems.join("\n  ")}`);
    process.exit(1);
  }
  console.log(`check-dist: ${dir} is clean (no ROMs, saves, BIOS/firmware or dev-only emulator assets)`);
}
