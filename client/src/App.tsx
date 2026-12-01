import { Canvas } from "@react-three/fiber";
import { Suspense, useEffect, useState } from "react";
import { FOV, Stage, type CameraMode } from "./hardware/Stage";
import { system } from "./os/System";
import { useStore } from "./store/profile";
import { FlatView } from "./ui/FlatView";
import { Hud } from "./ui/Hud";
import { People } from "./ui/People";

function hasWebGL() {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

export default function App() {
  const view = useStore((s) => s.view);
  const setView = useStore((s) => s.setView);
  const [mode, setMode] = useState<CameraMode>("play");
  const [lidOpen, setLidOpen] = useState(true);
  const [webgl] = useState(hasWebGL);

  useEffect(() => {
    if (!webgl) setView("flat");
  }, [webgl, setView]);

  // Flat view has no lid: keep the system awake.
  useEffect(() => {
    if (view === "flat") system.setLid(true);
  }, [view]);

  return (
    <div className="app">
      {view === "3d" && webgl ? (
        <Canvas
          className="stage"
          shadows
          dpr={[1, 2]}
          camera={{ fov: FOV, position: [0, 30, 20], near: 0.5, far: 400 }}
          gl={{ antialias: true, powerPreference: "high-performance" }}
        >
          <Suspense fallback={null}>
            <Stage mode={mode} lidOpen={lidOpen} onLidToggle={() => setLidOpen((o) => !o)} />
          </Suspense>
        </Canvas>
      ) : (
        <FlatView />
      )}
      <People />
      <Hud mode={mode} setMode={setMode} lidOpen={lidOpen} setLidOpen={setLidOpen} webgl={webgl} />
    </div>
  );
}
