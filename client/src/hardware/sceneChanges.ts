import type { Camera, Color, DirectionalLight, InstancedMesh, Material, Mesh, Object3D, Scene, Texture, WebGLRenderer } from "three";
import { MOTION_EPSILON } from "./sceneMotion";

type Surface = Material & { color?: Color; emissive?: Color; emissiveIntensity?: number; map?: Texture; alphaMap?: Texture; bumpMap?: Texture };

/** Compare the scene inputs that can change outside React during a simulation tick. */
export function trackSceneChanges() {
  const previous: unknown[] = [];
  let cursor = 0;
  let changed = false;
  function compare(value: unknown, epsilon = 0) {
    const before = previous[cursor];
    if (before !== value && !(epsilon && typeof before === "number" && typeof value === "number" && Math.abs(before - value) < epsilon)) {
      previous[cursor] = value;
      changed = true;
    }
    cursor++;
  }
  function pose(object: Object3D, epsilon = 0) {
    if (!object.matrixAutoUpdate) {
      for (const value of object.matrix.elements) compare(value, epsilon);
      return;
    }
    const { position, quaternion, scale } = object;
    compare(position.x, epsilon); compare(position.y, epsilon); compare(position.z, epsilon);
    compare(quaternion.x, epsilon); compare(quaternion.y, epsilon); compare(quaternion.z, epsilon); compare(quaternion.w, epsilon);
    compare(scale.x); compare(scale.y); compare(scale.z);
  }
  function color(value?: Color) {
    compare(value?.r); compare(value?.g); compare(value?.b);
  }
  const originalFiltering = new WeakMap<Texture, number>();
  let anisotropyLimit = 8;
  function texture(value?: Texture | null) {
    if (value && (value.anisotropy > anisotropyLimit || originalFiltering.has(value))) {
      const original = Math.max(originalFiltering.get(value) ?? 1, value.anisotropy);
      const next = Math.min(original, anisotropyLimit);
      if (value.anisotropy !== next) {
        value.anisotropy = next;
        value.needsUpdate = true;
      }
      if (original > next) originalFiltering.set(value, original);
      else originalFiltering.delete(value);
    }
    compare(value);
    compare(value?.version);
  }
  function surface(material: Surface) {
    compare(material);
    compare(material.version);
    compare(material.visible);
    compare(material.opacity);
    compare(material.emissiveIntensity);
    color(material.color);
    color(material.emissive);
    texture(material.map);
    texture(material.alphaMap);
    texture(material.bumpMap);
  }
  const visit = (object: Object3D) => {
    compare(object);
    compare(object.layers.mask);
    pose(object);
    const light = object as DirectionalLight;
    if (light.isLight) {
      compare(light.intensity);
      color(light.color);
      if (light.isDirectionalLight) pose(light.target);
    }
    const mesh = object as Mesh & Partial<InstancedMesh>;
    if (!mesh.geometry) return;
    compare(mesh.renderOrder);
    compare(mesh.castShadow);
    compare(mesh.receiveShadow);
    compare(mesh.geometry);
    for (const key in mesh.geometry.attributes) {
      const attribute = mesh.geometry.attributes[key];
      compare(attribute);
      compare("version" in attribute ? attribute.version : attribute.data.version);
    }
    compare(mesh.instanceMatrix?.version);
    compare(mesh.instanceColor?.version);
    compare(mesh.count);
    if (Array.isArray(mesh.material)) mesh.material.forEach(surface);
    else surface(mesh.material);
  };
  return (gl: WebGLRenderer, scene: Scene, camera: Camera, anisotropy = 8) => {
    anisotropyLimit = anisotropy;
    cursor = 0;
    changed = false;
    compare(gl.domElement.width);
    compare(gl.domElement.height);
    compare(camera);
    pose(camera, MOTION_EPSILON);
    for (const value of camera.projectionMatrix.elements) compare(value);
    compare(scene.background);
    color(scene.background && "isColor" in scene.background ? scene.background : undefined);
    texture(scene.environment);
    compare(scene.environmentIntensity);
    scene.traverseVisible(visit);
    if (previous.length !== cursor) {
      previous.length = cursor;
      changed = true;
    }
    return changed;
  };
}
