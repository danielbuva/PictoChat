import { useFrame, useThree, type RenderCallback } from "@react-three/fiber";
import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react";

export const ModelActive = createContext(true);
type Frames = Set<React.RefObject<RenderCallback>>;
const ModelFrames = createContext<Frames | null>(null);

function AnimateBody({ callbacks }: { callbacks: Frames }) {
  useFrame((state, delta, xrFrame) => {
    for (const callback of callbacks) callback.current(state, delta, xrFrame);
  });
  return null;
}

/** A parked body owns no active frame subscription, raycaster or pointer gesture. */
export function ModelActivity({ active, children }: { active: boolean; children: ReactNode }) {
  const setEvents = useThree((state) => state.setEvents);
  const [frames] = useState<Frames>(() => new Set());
  useLayoutEffect(() => { setEvents({ enabled: active }); }, [active, setEvents]);
  return <ModelActive.Provider value={active}>
    <ModelFrames.Provider value={frames}>
      {children}
      {active && <AnimateBody callbacks={frames} />}
    </ModelFrames.Provider>
  </ModelActive.Provider>;
}

export function useModelFrame(callback: RenderCallback) {
  const frames = useContext(ModelFrames);
  const current = useRef(callback);
  useLayoutEffect(() => { current.current = callback; });
  useLayoutEffect(() => {
    if (!frames) throw new Error("Model animation requires a mounted console body");
    frames.add(current);
    return () => { frames.delete(current); };
  }, [frames]);
}
