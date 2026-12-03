import { getGPUTier, type ModelEntry } from "detect-gpu";
import { applyGpuTier } from "./store";

// Only the matching vendor's table is fetched, from the same release and origin.
const tables = import.meta.glob("../../../node_modules/detect-gpu/dist/benchmarks/*.json", { eager: true, import: "default", query: "?url&no-inline" });
let checking: Promise<void> | undefined;
export function classifyGpu(context: WebGLRenderingContext | WebGL2RenderingContext) {
  if (checking) return checking;
  // Supplying the renderer string keeps benchmark probes off the live console framebuffer.
  const debug = context.getExtension("WEBGL_debug_renderer_info");
  const renderer = context.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? context.RENDERER) as string;
  if (!renderer) return;
  return checking = getGPUTier({ override: {
    renderer,
    async loadBenchmarks(file) {
      const url = tables[`../../../node_modules/detect-gpu/dist/benchmarks/${file}`];
      if (typeof url !== "string") return [];
      const response = await fetch(url);
      if (!response.ok) return [];
      const [, ...entries]: [string, ...ModelEntry[]] = await response.json();
      return entries;
    },
  } }).then(({ type, tier }) => {
    if (type === "BENCHMARK" || type === "BLOCKLISTED") applyGpuTier(tier);
  }).catch(() => { /* Missing or masked GPUs still use device hints and live timing. */ });
}
