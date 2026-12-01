import * as THREE from "three";
import { SCREEN_H, SCREEN_W } from "@pictochat/shared";

/**
 * One 256×192 DS display. Apps draw into `ctx` in logical pixels; the canvas
 * backs a nearest-filtered texture on the 3D screen mesh (and the flat
 * accessibility view), so every logical pixel stays crisp at any zoom.
 */
export class Screen {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  readonly texture: THREE.CanvasTexture;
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
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.magFilter = THREE.NearestFilter;
    this.texture.minFilter = THREE.LinearMipmapLinearFilter;
    this.texture.generateMipmaps = true;
    this.texture.anisotropy = 4;
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.clear("#000");
  }

  clear(color = "#fff") {
    this.ctx.fillStyle = color;
    this.ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);
  }

  /** Call after drawing to push the frame to the GPU and flat views. */
  present() {
    this.texture.needsUpdate = true;
    for (const l of this.listeners) l();
  }

  onPresent(fn: () => void) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}
