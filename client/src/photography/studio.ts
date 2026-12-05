import {
  Color, DirectionalLight, HemisphereLight, InstancedMesh, Mesh, MeshBasicMaterial, Scene, Spherical,
  SRGBColorSpace, Vector3, WebGLRenderTarget, type Material, type Texture,
} from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { PhotoSource } from "./source";

export const LIGHTS = {
  Studio: { background: "#ddd9d1", sky: "#ffffff", ground: "#979ba6", key: "#fff5e8", direction: [5, 12, 8] },
  Sunset: { background: "#e4b39f", sky: "#ffe1c3", ground: "#a68cb0", key: "#ffb077", direction: [-11, 5, 3] },
  Moonlight: { background: "#343b55", sky: "#b8d6ff", ground: "#7984b4", key: "#9dbfff", direction: [6, 7, -8] },
} as const;
export type Lighting = keyof typeof LIGHTS;
export const SIZES = [[800, 600], [1600, 1200], [1200, 1600], [1200, 1200], [1920, 1080], [1080, 1920]] as const;
export type PhotoSize = typeof SIZES[number];

function replaceScreens(material: Material, lcd: readonly Texture[], masked: Set<Texture>, blank: Material) {
  let screen = false;
  for (const texture of lcd) {
    if (Object.values(material).includes(texture)) { masked.add(texture); screen = true; }
  }
  return screen ? blank : material;
}

/** Export only the original hardware/accessory subtree, with both live LCDs replaced. */
export function buildPhotoScene(source: PhotoSource) {
  const scene = new Scene();
  source.console.updateWorldMatrix(true, true);
  const body = source.console.clone(true);
  body.matrixAutoUpdate = false;
  body.matrix.copy(source.console.matrixWorld);
  const blank = new MeshBasicMaterial({ color: "#272b2b", toneMapped: false });
  const masked = new Set<Texture>();
  const instances: InstancedMesh[] = [];
  body.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    if (node instanceof InstancedMesh) instances.push(node);
    node.material = Array.isArray(node.material)
      ? node.material.map((m) => replaceScreens(m, source.lcd, masked, blank))
      : replaceScreens(node.material, source.lcd, masked, blank);
  });
  function dispose() {
    blank.dispose();
    instances.forEach((mesh) => mesh.dispose());
    scene.clear();
  }
  if (masked.size !== 2) {
    dispose();
    throw new Error("The console is still loading. Close photography and try again when both screens are visible.");
  }
  scene.add(body);
  scene.environment = source.environment;
  scene.environmentIntensity = 0.75;
  const sky = new HemisphereLight(0xffffff, 0xffffff, 1.3);
  const key = new DirectionalLight(0xffffff, 2.3);
  const fill = new DirectionalLight(0xfff3e9, 0.5);
  fill.position.set(-8, 5, 5);
  scene.add(sky, key, fill);
  scene.background = new Color();
  function lighting(choice: Lighting) {
    const preset = LIGHTS[choice];
    (scene.background as Color).set(preset.background);
    sky.color.set(preset.sky);
    sky.groundColor.set(preset.ground);
    key.color.set(preset.key);
    key.position.fromArray(preset.direction);
  }
  lighting("Studio");
  return { scene, lighting, dispose };
}

export function createStudio(source: PhotoSource, canvas: HTMLCanvasElement, onChange: () => void, onError: (message: string) => void) {
  const studio = buildPhotoScene(source);
  const camera = source.camera.clone();
  const controls = new OrbitControls(camera, canvas);
  controls.target.copy(source.target);
  controls.minDistance = 1;
  controls.maxDistance = 100;
  controls.update();
  controls.saveState();
  const gl = source.gl;
  const target = new WebGLRenderTarget(1, 1, { colorSpace: SRGBColorSpace });
  let size: PhotoSize = SIZES[0];
  let raf = 0;
  let disposed = false;
  let bytes = new Uint8Array(0);
  let raster: ImageData | undefined;

  function render(output: HTMLCanvasElement, width: number, height: number) {
    if (gl.getContext().isContextLost()) throw new Error("The graphics context was lost. Close photography and try again.");
    if (width > gl.capabilities.maxTextureSize || height > gl.capabilities.maxTextureSize) throw new Error("Choose a smaller photo size on this device.");
    target.setSize(width, height);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    const length = width * height * 4;
    if (bytes.length !== length) bytes = new Uint8Array(length);
    const previous = gl.getRenderTarget();
    try {
      gl.setRenderTarget(target);
      gl.render(studio.scene, camera);
      gl.readRenderTargetPixels(target, 0, 0, width, height, bytes);
    } finally { gl.setRenderTarget(previous); }
    if (output.width !== width) output.width = width;
    if (output.height !== height) output.height = height;
    const ctx = output.getContext("2d");
    if (!ctx) throw new Error("This browser could not prepare a photo.");
    if (raster?.width !== width || raster.height !== height) raster = ctx.createImageData(width, height);
    const stride = width * 4;
    for (let y = 0; y < height; y++) {
      const start = (height - y - 1) * stride;
      raster.data.set(bytes.subarray(start, start + stride), y * stride);
    }
    ctx.putImageData(raster, 0, 0);
  }

  const viewport = canvas.parentElement!;
  function preview() {
    raf = 0;
    const scale = Math.min(viewport.clientWidth / size[0], viewport.clientHeight / size[1]);
    if (scale <= 0) return;
    const width = Math.max(1, Math.round(size[0] * scale)), height = Math.max(1, Math.round(size[1] * scale));
    canvas.style.width = width + "px"; canvas.style.height = height + "px";
    const ratio = Math.min(1, 960 / Math.max(width, height));
    try { render(canvas, Math.max(1, Math.round(width * ratio)), Math.max(1, Math.round(height * ratio))); }
    catch (error) { onError(error instanceof Error ? error.message : "Photo preview unavailable."); }
  }
  function redraw() { if (!disposed && !raf) raf = requestAnimationFrame(preview); }
  function change() { onChange(); redraw(); }
  controls.addEventListener("change", change);
  const resize = new ResizeObserver(redraw);
  resize.observe(viewport);
  redraw();
  return {
    lighting(value: Lighting) { studio.lighting(value); change(); },
    resize(value: PhotoSize) { size = value; change(); },
    reset() { controls.reset(); },
    key(key: string, shift: boolean) {
      const x = Number(key === "ArrowRight") - Number(key === "ArrowLeft");
      const y = Number(key === "ArrowUp") - Number(key === "ArrowDown");
      const zoom = key === "+" || key === "=" ? 0.85 : key === "-" ? 1.15 : 1;
      if (!x && !y && zoom === 1) return false;
      const delta = camera.position.clone().sub(controls.target);
      if (shift && (x || y)) {
        const movement = new Vector3(x, y, 0).applyQuaternion(camera.quaternion).multiplyScalar(delta.length() * 0.045);
        controls.target.add(movement);
        camera.position.add(movement);
      } else {
        const spherical = new Spherical().setFromVector3(delta);
        spherical.theta += x * 0.12;
        spherical.phi -= y * 0.12;
        spherical.makeSafe();
        spherical.radius = Math.min(controls.maxDistance, Math.max(controls.minDistance, spherical.radius * zoom));
        camera.position.copy(controls.target).add(new Vector3().setFromSpherical(spherical));
      }
      controls.update();
      return true;
    },
    async capture() {
      const out = document.createElement("canvas");
      try {
        render(out, size[0], size[1]);
        return await new Promise<Blob>((resolve, reject) => out.toBlob((blob) => blob ? resolve(blob) : reject(new Error("Couldn’t encode the PNG.")), "image/png"));
      } finally { out.width = out.height = 1; redraw(); }
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(raf);
      resize.disconnect();
      controls.dispose();
      target.dispose();
      studio.dispose();
    },
  };
}
