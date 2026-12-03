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
import { readStartupGeometry } from "./hardware/models/geometryStorage";
import { loadedModel, loadModel } from "./hardware/loadModel";

async function prepareScene() {
  const hardware = useStore.getState().hardware;
  const imports = Promise.all([
    import("@react-three/fiber"),
    import("./hardware/Stage"),
    import("three"),
    loadModel(hardware.model),
  ]);
  const [[{ Canvas }, { FOV, Stage }, three, definition], geometry, { installStartupGeometry }] = await Promise.all([
    imports, readStartupGeometry(hardware.model, imports), import("./hardware/models/persistentMemo"),
  ]);
  installStartupGeometry(geometry);
  type Textures = Pick<ComponentProps<typeof Stage>, "topTexture" | "bottomTexture">;
  type SceneProps = Omit<ComponentProps<typeof Stage>, keyof Textures | "model" | "hardware">;

  function TexturedStage(props: SceneProps) {
    const requested = useStore((s) => s.hardware);
    const last = useRef({ hardware, definition });
    const next = loadedModel(requested.model);
    const displayed = next ? { hardware: requested, definition: next } : last.current;
    const [, update] = useState(0);
    const [failure, setFailure] = useState<Error>();
    useLayoutEffect(() => { last.current = displayed; }, [displayed.hardware, displayed.definition]);
    useEffect(() => {
      if (next) return;
      let cancelled = false;
      void loadModel(requested.model).then(() => {
        if (!cancelled) update((value) => value + 1);
      }, (error: unknown) => {
        if (!cancelled) setFailure(error instanceof Error ? error : new Error(String(error)));
      });
      return () => { cancelled = true; };
    }, [requested.model, next]);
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
    if (failure) throw failure;
    return textures ? <Stage {...props} {...textures} hardware={displayed.hardware} model={displayed.definition} /> : null;
  }

  return {
    default: function ConsoleScene(props: SceneProps) {
      return (
        <Canvas
          className="stage"
          frameloop="never"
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
}

let scenePreparation: ReturnType<typeof prepareScene> | undefined;
const loadScene = () => scenePreparation ??= prepareScene();
const Scene = lazy(loadScene);

export function preloadSavedScene() {
  // Zustand's local-storage settings have hydrated before React or WebGL mounts.
  if (useStore.getState().view === "3d") void loadScene().catch(() => {});
}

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
