import createWebP from "@jsquash/webp/codec/enc/webp_enc.js";
import { defaultOptions } from "@jsquash/webp/meta.js";

const scope = self as unknown as {
  postMessage(data: ArrayBuffer | null, transfer: Transferable[]): void;
  onmessage: (event: MessageEvent<Blob>) => void;
};

// Some canvas implementations return PNG for a requested WebP. Encode the local
// fallback off the main thread; the worker only loads for those implementations.
scope.onmessage = async (event) => {
  try {
    const image = await createImageBitmap(event.data);
    const canvas = new OffscreenCanvas(image.width, image.height);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Offscreen canvas unavailable");
    context.drawImage(image, 0, 0);
    image.close();
    const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height);
    const encoder = await createWebP();
    const bytes = encoder.encode(data, width, height, { ...defaultOptions, quality: 90, method: 0 });
    const buffer = bytes && new Uint8Array(bytes).buffer;
    scope.postMessage(buffer, buffer ? [buffer] : []);
  } catch {
    scope.postMessage(null, []);
  }
};
