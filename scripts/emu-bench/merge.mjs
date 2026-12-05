// Replace runs in a results file with re-measured ones (same gpu/config/workload/core).
//   node scripts/emu-bench/merge.mjs <base.json> <patch.json>
import { readFileSync, writeFileSync } from "node:fs";
const [basePath, patchPath] = process.argv.slice(2);
const base = JSON.parse(readFileSync(basePath, "utf8"));
const patch = JSON.parse(readFileSync(patchPath, "utf8"));
const key = (r) => [r.gpu, r.config, r.workload, r.core].join("|");
const repl = new Map(patch.runs.map((r) => [key(r), { ...r, remeasured: patch.generated }]));
base.runs = base.runs.map((r) => repl.get(key(r)) ?? r);
for (const [k, r] of repl) if (!base.runs.some((b) => key(b) === k)) base.runs.push(r);
writeFileSync(basePath, JSON.stringify(base, null, 2) + "\n");
console.log(`merged ${repl.size} runs into ${basePath}`);
