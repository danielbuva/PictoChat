// Summarise benchmark JSON as Markdown tables (for docs/EMULATORS.md).
//   node scripts/emu-bench/report.mjs docs/benchmarks/emulators/*.json
import { readFileSync } from "node:fs";

const files = process.argv.slice(2);
const runs = files.flatMap((f) => JSON.parse(readFileSync(f, "utf8")).runs.map((r) => ({ ...r, file: f })));
const f1 = (v) => (v == null || Number.isNaN(v) ? "–" : v.toFixed(1));
const f2 = (v) => (v == null || Number.isNaN(v) ? "–" : v.toFixed(2));
const pc = (v) => (v == null ? "–" : `${Math.round(v * 100)}%`);
const mib = (b) => (b == null ? "–" : (b / 2 ** 20).toFixed(0));

function table(title, rows, cols) {
  console.log(`\n### ${title}\n`);
  console.log(`| ${cols.map((c) => c[0]).join(" | ")} |`);
  console.log(`| ${cols.map(() => "---").join(" | ")} |`);
  for (const r of rows) console.log(`| ${cols.map((c) => c[1](r)).join(" | ")} |`);
}

const groups = new Map();
for (const r of runs) {
  const k = `${r.gpu} · ${r.config}`;
  if (!groups.has(k)) groups.set(k, []);
  groups.get(k).push(r);
}

for (const [k, rows] of groups) {
  table(k, rows, [
    ["Workload", (r) => r.workload],
    ["Core", (r) => r.core + (r.mode && r.mode !== "worker" ? ` (${r.mode})` : "")],
    ["Unthrottled fps (× HW)", (r) => (r.error ? `error: ${r.error}` : `${f1(r.unthrottled.emulatedFps)} (${pc(r.unthrottled.speedVsHardware)})`)],
    ["Throttled fps", (r) => (r.error ? "" : f1(r.throttled.emulatedFps))],
    ["Core ms p50/p95/p99", (r) => (r.error ? "" : `${f2(r.throttled.coreMs.p50)} / ${f2(r.throttled.coreMs.p95)} / ${f2(r.throttled.coreMs.p99)}`)],
    ["Present gap p95/p99 ms", (r) => (r.error ? "" : `${f1(r.throttled.main.present.p95)} / ${f1(r.throttled.main.present.p99)}`)],
    ["Underruns", (r) => (r.error ? "" : r.throttled.audio?.underruns ?? "–")],
    ["Main-thread lag p99 ms", (r) => (r.error ? "" : f1(r.throttled.main.eventLoopLag?.p99))],
    ["Long tasks", (r) => (r.error ? "" : r.throttled.main.longTaskSupported ? r.throttled.main.longTasks : "n/a")],
    ["rAF p95 ms", (r) => (r.error ? "" : f1(r.throttled.main.raf.p95))],
    ["Latency p50/p95 ms", (r) => (r.latency ? `${f1(r.latency.toPaintMs.p50)} / ${f1(r.latency.toPaintMs.p95)}` : "–")],
    ["Init / load ms", (r) => (r.error ? "" : `${f1(r.initMs)} / ${f1(r.loadMs)}`)],
    ["WASM MiB", (r) => (r.error ? "" : mib(r.memory?.wasmBytes))],
    ["JS heap MiB", (r) => (r.error ? "" : mib(r.memory?.jsHeapUsed))],
    ["Save", (r) => (r.save ? (r.save.ok ? `ok (${r.save.saveBytes} B)` : "FAIL") : "–")],
    ["Echo", (r) => (r.echo ? (r.echo.ok ? `ok (±${r.echo.touchError}px)` : "FAIL") : "–")],
  ]);
}
