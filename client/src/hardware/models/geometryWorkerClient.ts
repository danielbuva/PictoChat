import type { GeometryWorkerReply, GeometryWorkerRequest } from "./geometryWorkerProtocol";

declare global {
  interface Window {
    __dualscreenGeometryPreload?: { url: string; controller: AbortController; response: Promise<Response | undefined> };
  }
}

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
    const transfer = request.kind === "preloaded-stream" ? [request.body]
      : request.kind === "preloaded-bytes" ? [request.bytes] : [];
    try { worker.postMessage(request, transfer); } catch { finish(); }
  });
}

let streamTransferable: boolean | undefined;
function canTransferStreams() {
  if (streamTransferable === undefined) {
    try {
      const probe = new ReadableStream();
      structuredClone(probe, { transfer: [probe] });
      streamTransferable = true;
    } catch {
      streamTransferable = false;
    }
  }
  return streamTransferable;
}

export const downloadGeometryInWorker = typeof Worker === "undefined" ? undefined
  : async (url: string, size: number, signal: AbortSignal, progress: (received: number) => void) => {
    let request: GeometryWorkerRequest = { kind: "baked", url, size };
    const preload = window.__dualscreenGeometryPreload;
    if (preload?.url === url) {
      delete window.__dualscreenGeometryPreload;
      // Adopt the head's existing fetch. Link preloads can be fetched again
      // across contexts in WebKit, even with matching request settings.
      if (signal.aborted) preload.controller.abort();
      else signal.addEventListener("abort", () => preload.controller.abort(), { once: true });
      const response = await preload.response;
      if (!response?.ok || signal.aborted) return;
      if (response.body && size && canTransferStreams()) {
        request = { kind: "preloaded-stream", body: response.body, size };
      } else {
        const bytes = await response.arrayBuffer();
        progress(bytes.byteLength);
        request = { kind: "preloaded-bytes", bytes };
      }
    }
    return (await prepareGeometry(request, signal, progress))?.shapes;
  };
