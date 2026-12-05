import { createPortal, flushSync, useThree } from "@react-three/fiber";
import { createRef, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Group, type Mesh, type Object3D } from "three";
import type { ConsoleModel } from "../store/profile";
import type { ConsoleModelDefinition, ConsoleModelProps } from "./types";
import { ModelActivity } from "./models/modelActivity";
import { BodyPreview } from "./models/persistentMemo";
import { bodyMemory, retentionBudget } from "./modelRetention";

interface Body {
  id: ConsoleModel;
  root: Group;
  bottom: React.RefObject<Mesh | null>;
  content: ReactNode;
  preview: boolean;
}

/** Each body owns a picking layer. Only the active portal is attached to the scene. */
function BodyPortal({ body, active }: { body: Body; active: boolean }) {
  return createPortal(<ModelActivity active={active}>{body.content}</ModelActivity>, body.root);
}

export function ModelBodies({ retain, id, View, preview, controls, activeRoot, drawnFinalBodies }: {
  retain: boolean;
  id: ConsoleModel;
  View: ConsoleModelDefinition["View"];
  preview?: Readonly<Record<string, unknown>>;
  controls: ConsoleModelProps;
  activeRoot: React.RefObject<Group | null>;
  drawnFinalBodies: React.RefObject<WeakSet<Object3D>>;
}) {
  const gl = useThree((state) => state.gl);
  const host = useRef<Group>(null);
  const previous = useRef<{ active: Body; hidden?: Body }>(null);
  const [generation, reset] = useState(0);
  useLayoutEffect(() => {
    // A lost context no longer has warm GPU buffers. Drop the spare and build fresh on restore.
    const lost = () => flushSync(() => reset((value) => value + 1));
    const canvas = gl.domElement;
    canvas.addEventListener("webglcontextlost", lost);
    return () => canvas.removeEventListener("webglcontextlost", lost);
  }, [gl]);

  const { root, bottom } = useMemo(() => {
    const hit = previous.current?.hidden;
    if (hit?.id === id) return { root: hit.root, bottom: hit.bottom };
    return { root: new Group(), bottom: createRef<Mesh>() };
  }, [id]);

  const active: Body = { id, root, bottom, preview: Boolean(preview),
    content: <BodyPreview.Provider value={preview}><View {...controls} bottomScreenRef={bottom} /></BodyPreview.Provider> };
  const hidden = useMemo(() => {
    const pair = previous.current;
    if (!retain || !pair || gl.getContext().isContextLost()) return;
    const candidate = pair.active.id !== id && !pair.active.preview && drawnFinalBodies.current.has(pair.active.root)
      ? pair.active : pair.hidden;
    if (!candidate || candidate.id === id) return;
    const budget = retentionBudget((navigator as Navigator & { deviceMemory?: number }).deviceMemory,
      (performance as Performance & { memory?: Parameters<typeof retentionBudget>[1] }).memory);
    if (budget && bodyMemory(candidate.root, [controls.topTexture, controls.bottomTexture]).estimatedBytes <= budget) return candidate;
    // Reconsider only when a body leaves the foreground or the context is lost.
  }, [id, generation, gl, retain]);
  useLayoutEffect(() => {
    previous.current = { active, hidden };
    activeRoot.current = root;
    controls.bottomScreenRef.current = bottom.current;
  });
  useLayoutEffect(() => {
    const parent = host.current!;
    parent.add(root);
    return () => { parent.remove(root); };
  }, [root]);

  return <>
    <group ref={host} />
    {[active, ...(hidden ? [hidden] : [])].map((body) =>
      <BodyPortal key={body.id} body={body} active={body === active} />)}
  </>;
}
