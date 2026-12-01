import { lazy, Suspense, useEffect, useState, type ComponentProps } from "react";
import type { CameraMode } from "./hardware/Stage";
import { system } from "./os/System";
import { useStore } from "./store/profile";
import { FlatView } from "./ui/FlatView";
import { Hud } from "./ui/Hud";
import { People } from "./ui/People";

const Scene = lazy(async () => {
  const [{ Canvas }, { FOV, Stage }, three] = await Promise.all([
    import("@react-three/fiber"),
    import("./hardware/Stage"),
    import("three"),
  ]);
  system.screens.top.enableTexture(three);
  system.screens.bottom.enableTexture(three);

  return {
    default: function ConsoleScene(props: ComponentProps<typeof Stage>) {
      return (
        <Canvas
          className="stage"
          shadows
          dpr={[1, 2]}
          camera={{ fov: FOV, position: [0, 30, 20], near: 0.5, far: 400 }}
          gl={{ antialias: true, powerPreference: "high-performance" }}
        >
          <Suspense fallback={null}>
            <Stage {...props} />
          </Suspense>
        </Canvas>
      );
    },
  };
});

function hasWebGL() {
  try {
    const c = document.createElement("canvas");
    const gl = c.getContext("webgl2") || c.getContext("webgl");
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    return !!gl;
  } catch {
    return false;
  }
}

export default function App() {
  const view = useStore((s) => s.view);
  const setView = useStore((s) => s.setView);
  const [mode, setMode] = useState<CameraMode>("play");
  const [lidOpen, setLidOpen] = useState(true);
  const [webgl, setWebGL] = useState<boolean>();
  // Probe after mounting so creating a GL context does not block flat view's first render.
  useEffect(() => { setWebGL(hasWebGL()); }, []);

  useEffect(() => {
    if (webgl === false) setView("flat");
  }, [webgl, setView]);

  // Flat view has no lid: keep the system awake.
  useEffect(() => {
    if (view === "flat") system.setLid(true);
  }, [view]);

  return (
    <div className="app">
      {view === "flat" || webgl === false ? (
        <FlatView />
      ) : webgl && (
        <Suspense fallback={null}>
          <Scene mode={mode} lidOpen={lidOpen} onLidToggle={() => setLidOpen((o) => !o)} />
        </Suspense>
      )}
      <People />
      <Hud mode={mode} setMode={setMode} lidOpen={lidOpen} setLidOpen={setLidOpen} webgl={webgl === true} />
    </div>
  );
}
