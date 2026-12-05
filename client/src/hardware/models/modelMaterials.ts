import { useThree } from "@react-three/fiber";
import { useLayoutEffect, useMemo } from "react";
import type { WebGLRenderer } from "three";

interface Entry {
  colors: object;
  materials: unknown;
  dispose(): void;
}

const cache = new WeakMap<WebGLRenderer, Map<string, Entry>>();

function rendererMaterials(renderer: WebGLRenderer) {
  let entries = cache.get(renderer);
  if (!entries) cache.set(renderer, entries = new Map());
  return entries;
}

/** Keep the last set of materials for each model while its renderer is mounted. */
export function useModelMaterials<T>(model: string, colors: object, create: () => T, dispose: (materials: T) => void) {
  const renderer = useThree((state) => state.gl);
  const entry = useMemo(() => {
    const previous = rendererMaterials(renderer).get(model);
    if (previous?.colors === colors) return previous;
    const materials = create();
    return { materials, colors, dispose: () => dispose(materials) };
    // A model's material factories depend on its immutable palette.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [renderer, model, colors]);
  useLayoutEffect(() => {
    const entries = rendererMaterials(renderer);
    const previous = entries.get(model);
    entries.set(model, entry);
    if (previous !== entry) previous?.dispose();
  }, [renderer, model, entry]);
  return entry.materials as T;
}

export function disposeModelMaterials(renderer: WebGLRenderer) {
  cache.get(renderer)?.forEach((entry) => entry.dispose());
  cache.delete(renderer);
}
