// Run against a production client built with `npm run build -w client -- --manifest`.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { checkDist } from "./check-dist.mjs";

const models = {
  lite: "DSLite.tsx",
  phat: "OriginalDS.ts",
  dsi: "DSi.ts",
  dsixl: "DSiXL.ts",
};
const encodings = { br: ".br", gzip: ".gz" };

function measureDownloads(dist) {
  const manifest = JSON.parse(readFileSync(join(dist, ".vite/manifest.json"), "utf8"));
  const entries = Object.entries(manifest);
  const workerFiles = new Set(entries.filter(([, chunk]) => chunk.isWorkerEntry).map(([, chunk]) => chunk.file));
  const groups = {};

  function filesForChunk(chunk) {
    // Vite lists worker URLs as assets of the referencing chunk. Workers load only when constructed.
    return [chunk.file, ...(chunk.css ?? []), ...(chunk.assets ?? []).filter((file) => !workerFiles.has(file))];
  }

  function staticFiles(...roots) {
    const visited = new Set();
    const files = new Set();
    function visit(key) {
      if (visited.has(key)) return;
      const chunk = manifest[key];
      if (!chunk) throw new Error(`Missing manifest chunk: ${key}`);
      visited.add(key);
      for (const file of filesForChunk(chunk)) files.add(file);
      for (const dependency of chunk.imports ?? []) visit(dependency);
    }
    for (const key of roots) visit(key);
    return [...files];
  }

  function entry(suffix, worker = false) {
    const matches = entries.filter(([, chunk]) => chunk.src?.endsWith(suffix) && (worker ? chunk.isWorkerEntry : !chunk.isWorker));
    if (matches.length !== 1) throw new Error(`Expected one manifest entry for ${suffix}, found ${matches.length}`);
    return matches[0][0];
  }

  function size(files) {
    const total = { br: 0, gzip: 0 };
    for (const file of new Set(files)) {
      const path = join(dist, file);
      const raw = statSync(path).size;
      for (const [encoding, suffix] of Object.entries(encodings)) {
        total[encoding] += statSync(path + suffix, { throwIfNoEntry: false })?.size ?? raw;
      }
    }
    return total;
  }

  const flat = ["index.html", ...staticFiles("index.html"), "app.webmanifest", "icons/app-192.png"];
  const scene = staticFiles(
    "index.html",
    entry("src/hardware/Stage.tsx"),
    entry("src/ui/ConsoleScene.tsx"),
    entry("/@react-three/fiber/dist/react-three-fiber.esm.js"),
    entry("src/hardware/models/geometry.worker.ts", true),
  );
  const assets = readdirSync(join(dist, "assets"));
  const posters = readdirSync(join(dist, "console-posters"));

  groups["first-view/flat"] = size(flat);
  groups["feature/shell-motion"] = size(filesForChunk(manifest[entry("src/ui/panel-motion.css")]));
  for (const [model, source] of Object.entries(models)) {
    const code = staticFiles(`src/hardware/models/${source}`).filter((file) => !scene.includes(file));
    const meshes = [model, `preview-${model}`].map((prefix) => {
      const matches = assets.filter((file) => file.startsWith(`console-${prefix}-`) && file.endsWith(".meshbin"));
      if (matches.length !== 1) throw new Error(`Expected one meshbin for ${prefix}, found ${matches.length}`);
      return `assets/${matches[0]}`;
    });
    const modelPosters = posters.filter((file) => file.startsWith(`${model}-`) && file.endsWith(".webp"));
    if (!modelPosters.length) throw new Error(`Missing posters for ${model}`);
    const poster = { br: 0, gzip: 0 };
    for (const file of modelPosters) {
      const bytes = size([`console-posters/${file}`]);
      groups[`poster/${file}`] = bytes;
      for (const encoding of Object.keys(encodings)) poster[encoding] = Math.max(poster[encoding], bytes[encoding]);
    }

    groups[`model/${model}/code`] = size(code);
    groups[`model/${model}/final`] = size([meshes[0]]);
    groups[`model/${model}/preview`] = size([meshes[1]]);
    const bytes = size([...flat, ...scene, ...code, ...meshes]);
    for (const encoding of Object.keys(encodings)) bytes[encoding] += poster[encoding];
    groups[`first-view/3d/${model}`] = bytes;
  }

  const controller = staticFiles(entry("src/input/controllerPage.ts"));
  groups["feature/controller-page"] = size(controller.filter(file => !flat.includes(file)));

  const roomUI = entry("src/environments/EnvironmentControls.tsx");
  for (const room of ["Desk", "Bedroom"]) {
    const selected = staticFiles(roomUI, entry(`src/environments/${room}.tsx`));
    groups[`feature/environment-${room.toLowerCase()}`] = size(selected.filter(file => !scene.includes(file)));
  }

  const dynamic = new Set(entries.flatMap(([, chunk]) => chunk.dynamicImports ?? []));
  for (const [key, chunk] of entries) {
    if (!dynamic.has(key) && !chunk.isDynamicEntry && !chunk.isWorkerEntry) continue;
    const group = `${chunk.isWorker ? "worker" : "lazy"}/${chunk.src ?? chunk.name}`;
    if (groups[group]) throw new Error(`Duplicate stable chunk name: ${group}`);
    groups[group] = size(filesForChunk(chunk));
  }

  const offlineWorker = "service-worker.js";
  const workerSource = readFileSync(join(dist, offlineWorker), "utf8");
  const release = workerSource.match(/^const RELEASE = (.*);$/m)?.[1];
  if (!release) throw new Error("Missing service worker release manifest");
  const { shell } = JSON.parse(release);
  if (!Array.isArray(shell) || !shell.includes("index.html") ||
      shell.some((file) => typeof file !== "string" || !/^[\w.-]+(?:\/[\w.-]+)*$/.test(file) ||
        file.split("/").some((segment) => segment === "." || segment === ".."))) {
    throw new Error("Invalid service worker shell manifest");
  }
  groups["feature/offline-shell"] = size([...shell, offlineWorker]);
  const emulator = staticFiles("src/emu/GameHost.ts", "src/emu/melonds/index.ts", entry("src/emu/worker.ts", true),
    entry("src/emu/audio.worklet.ts", true)).filter((file) => !flat.includes(file));
  for (const variant of ["melonds", "melonds-simd"]) {
    const core = `cores/melonds/${variant}`;
    groups[`feature/${variant}`] = size([...emulator, `${core}.mjs`, `${core}.wasm`]);
  }
  return Object.fromEntries(Object.keys(groups).sort().map((group) => [group, groups[group]]));
}

const args = process.argv.slice(2);
const measure = args[0] === "--measure";
const dist = resolve(args[Number(measure)] ?? fileURLToPath(new URL("../client/dist/", import.meta.url)));
try {
  const problems = checkDist(dist);
  if (problems.length) throw new Error(`Distribution check failed in ${dist}:\n  ${problems.join("\n  ")}`);
  const actual = measureDownloads(dist);
  if (measure) {
    console.log(JSON.stringify(actual, null, 2));
  } else {
    const { bytes: baseline, exceptions } = JSON.parse(readFileSync(new URL("../docs/benchmarks/download-baseline.json", import.meta.url), "utf8"));
    const failures = [];
    for (const [group, bytes] of Object.entries(actual)) {
      const exception = exceptions?.[group];
      if (exception && !exception.reason?.trim()) failures.push(`${group}: the exception requires a written reason`);
      for (const encoding of Object.keys(encodings)) {
        const reference = baseline[group]?.[encoding];
        const limit = exception?.[encoding] ?? (Number.isSafeInteger(reference) ? Math.floor(reference * 105 / 100) : undefined);
        if (!Number.isSafeInteger(limit) || limit < 0) failures.push(`${group}: missing ${encoding} baseline or exception`);
        else if (bytes[encoding] > limit) failures.push(`${group} (${encoding}): ${bytes[encoding]} B exceeds the ${limit} B limit`);
      }
    }
    if (failures.length) throw new Error(`Download budget exceeded:\n  ${failures.join("\n  ")}`);
    console.log(`Download budgets passed for ${Object.keys(actual).length} groups (Brotli and gzip).`);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
