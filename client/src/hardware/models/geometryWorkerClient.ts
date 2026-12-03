import type { GeometryWorkerReply, GeometryWorkerRequest } from "./geometryWorkerProtocol";

export function prepareGeometry(
  request: GeometryWorkerRequest,
  signal?: AbortSignal,
  progress?: (received: number) => void,
): Promise<Extract<GeometryWorkerReply, { kind: "ready" }> | undefined> {
  if (signal?.aborted || typeof Worker === "undefined") return Promise.resolve(undefined);
  return new Promise((resolve) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL("./geometry.worker.ts", import.meta.url), { type: "module", name: "console-geometry" });
    } catch {
      resolve(undefined);
      return;
    }
    const finish = (reply?: Extract<GeometryWorkerReply, { kind: "ready" }>) => {
      signal?.removeEventListener("abort", abort);
      worker.terminate();
      resolve(reply);
    };
    const abort = () => finish();
    signal?.addEventListener("abort", abort, { once: true });
    worker.onerror = abort;
    worker.onmessageerror = abort;
    worker.onmessage = ({ data }: MessageEvent<GeometryWorkerReply>) => {
      if (data.kind === "progress") progress?.(data.received);
      else finish(data.kind === "ready" ? data : undefined);
    };
    worker.postMessage(request);
  });
}

export const downloadGeometryInWorker = typeof Worker === "undefined" ? undefined
  : async (url: string, size: number, signal: AbortSignal, progress: (received: number) => void) =>
    (await prepareGeometry({ kind: "baked", url, size }, signal, progress))?.shapes;
