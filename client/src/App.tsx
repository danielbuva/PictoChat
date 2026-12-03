import { Component, lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from "react";
import type { CameraMode } from "./hardware/Stage";
import { system } from "./os/System";
import { useStore } from "./store/profile";
import { FlatView } from "./ui/FlatView";
import { Hud } from "./ui/Hud";
import { useThemeDocument, useThemeMode } from "./ui/theme";
import { People } from "./ui/People";
import { Games, type InsertRequest } from "./ui/Games";
import { useLibrary } from "./library/useLibrary";
import type { CartridgeControls } from "./hardware/cartridge/CartridgeShelf";

const Scene = lazy(async () => {
  const [{ Canvas }, { FOV, Stage }, three] = await Promise.all([
    import("@react-three/fiber"),
    import("./hardware/Stage"),
    import("three"),
    // Shapes kept from the last visit, so the console needn't be rebuilt (production only).
    import("./hardware/models/persistentMemo").then(({ preloadPersistent }) => preloadPersistent(useStore.getState().hardware.model)),
  ]);
  type Textures = Pick<ComponentProps<typeof Stage>, "topTexture" | "bottomTexture">;
  type SceneProps = Omit<ComponentProps<typeof Stage>, keyof Textures>;

  function TexturedStage(props: SceneProps) {
    const [textures, setTextures] = useState<Textures>();
    useLayoutEffect(() => {
      const top = system.screens.top.enableTexture(three);
      const bottom = system.screens.bottom.enableTexture(three);
      setTextures({ topTexture: top.texture, bottomTexture: bottom.texture });
      return () => {
        top.dispose();
        bottom.dispose();
      };
    }, []);
    return textures ? <Stage {...props} {...textures} /> : null;
  }

  return {
    default: function ConsoleScene(props: SceneProps) {
      return (
        <Canvas
          className="stage"
          shadows
          dpr={[1, 2]}
          camera={{ fov: FOV, position: [0, 30, 20], near: 0.5, far: 400 }}
          gl={{ antialias: true, powerPreference: "high-performance" }}
        >
          <Suspense fallback={null}>
            <TexturedStage {...props} />
          </Suspense>
        </Canvas>
      );
    },
  };
});

class SceneBoundary extends Component<{ children: ReactNode; onError(): void }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch() {
    this.props.onError();
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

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
  useThemeDocument(useThemeMode());
  const setView = useStore((s) => s.setView);
  const [mode, setMode] = useState<CameraMode>("play");
  const [viewKey, setViewKey] = useState(0);
  const [lidOpen, setLidOpen] = useState(true);
  const [webgl, setWebGL] = useState<boolean>();
  const flat = view === "flat" || webgl === false;
  // Probe after mounting so creating a GL context does not block flat view's first render.
  useEffect(() => { setWebGL(hasWebGL()); }, []);

  useEffect(() => {
    if (webgl === false) setView("flat");
  }, [webgl, setView]);

  // Cartridge collection: the 3D shelf beside the console and the Games panel
  // share one source of truth; the shelf's animation seats the card.
  const cartridges = useLibrary((s) => s.cartridges);
  const insertedId = useLibrary((s) => s.insertedId);
  const seat = useLibrary((s) => s.seat);
  const unseat = useLibrary((s) => s.unseat);
  const shelfControls = useRef<CartridgeControls | null>(null);
  const cartridgeShelf = useMemo(
    () => ({
      cartridges,
      controlsRef: shelfControls,
      initialInsertedId: insertedId,
      onInsert: (id: string) => seat(id),
      onEject: () => void unseat(),
    }),
    // The shelf reads initialInsertedId when the scene mounts, so a card seated or
    // ejected in flat view must reach the next 3D mount.
    [cartridges, insertedId, seat, unseat],
  );

  // Flat view has no lid: keep the system awake.
  useEffect(() => {
    if (flat) system.setLid(true);
  }, [flat]);

  return (
    <div className="app">
      {flat ? (
        <FlatView />
      ) : webgl && (
        <SceneBoundary onError={() => setWebGL(false)}>
          <Suspense fallback={null}>
            <Scene mode={mode} viewKey={viewKey} lidOpen={lidOpen} onLidToggle={() => setLidOpen((o) => !o)} cartridgeShelf={cartridgeShelf} />
          </Suspense>
        </SceneBoundary>
      )}
      <People />
      <Games physical={{ get current() { return flat ? null : shelfControls.current; } } as React.RefObject<InsertRequest | null>} />
      <Hud mode={mode} setMode={(m) => { setMode(m); if (m === "play") setViewKey((k) => k + 1); }} lidOpen={lidOpen} setLidOpen={setLidOpen} webgl={webgl === true} />
    </div>
  );
}
