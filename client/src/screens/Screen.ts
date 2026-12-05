import { SCREEN_H, SCREEN_W } from "@dualscreen/shared";

type TextureAPI = Pick<typeof import("three"),
  "CanvasTexture" | "NearestFilter" | "LinearMipmapLinearFilter" | "SRGBColorSpace">;

/**
 * One 256×192 DS display. Apps draw into `ctx` in logical pixels; the canvas
 * backs a nearest-filtered texture on the 3D screen mesh (and the flat
 * accessibility view), so every logical pixel stays crisp at any zoom.
 */
export class Screen {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  private listeners = new Set<() => void>();

  constructor(readonly name: "top" | "bottom") {
    this.canvas = document.createElement("canvas");
    this.canvas.width = SCREEN_W;
    this.canvas.height = SCREEN_H;
    this.canvas.dataset.screen = name;
    const ctx = this.canvas.getContext("2d", { willReadFrequently: false });
    if (!ctx) throw new Error("2D canvas unavailable");
    ctx.imageSmoothingEnabled = false;
    this.ctx = ctx;
    this.clear("#000");
  }

  /** The renderer owns this texture while the screen canvas persists across views. */
  enableTexture(three: TextureAPI) {
    const texture = new three.CanvasTexture(this.canvas);
    texture.magFilter = three.NearestFilter;
    texture.minFilter = three.LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.anisotropy = 4;
    texture.colorSpace = three.SRGBColorSpace;
    // The same canvas can receive several pointer batches before WebGL samples it.
    let pendingUpload = false;
    texture.onUpdate = () => { pendingUpload = false; };
    const unsubscribe = this.onPresent(() => {
      if (pendingUpload) return;
      pendingUpload = true;
      texture.needsUpdate = true;
    });
    return {
      texture,
      dispose() {
        unsubscribe();
        texture.dispose();
      },
    };
  }

  clear(color = "#fff") {
    this.ctx.fillStyle = color;
    this.ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);
  }

  /** Call after drawing to push the frame to the GPU and flat views. */
  present() {
    for (const l of this.listeners) l();
  }

  onPresent(fn: () => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}

/** Scratch pixels for transitions. The display canvas stays attached to both views. */
export function screenBuffer() {
  const canvas = document.createElement("canvas");
  canvas.width = SCREEN_W;
  canvas.height = SCREEN_H;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  return ctx;
}
