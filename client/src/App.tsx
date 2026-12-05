import { useRoom } from "./environments/preference";
import { PRODUCT_NAME } from "./brand";
import { useModalBackdrop } from "./ui/useModalBackdrop";
import { Component, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentProps, type ReactNode } from "react";
import { loadSceneModules } from "./hardware/sceneImports";
import { noteFeedbackError } from "./feedback/recentErrors";
import { system } from "./os/System";
import { useStore } from "./store/profile";
import { FlatView } from "./ui/FlatView";
import { Hud } from "./ui/Hud";
import { SoundUnlock } from "./ui/SoundUnlock";
import { useThemeDocument, useThemeMode } from "./ui/theme";
import { People } from "./ui/People";
import { Scrapbook } from "./ui/Scrapbook";
import { Games, type InsertRequest } from "./ui/Games";
import { useLibrary } from "./library/useLibrary";
import type { CartridgeControls } from "./hardware/cartridge/CartridgeShelf";
import { applyGpuTier, useGraphics } from "./graphics/store";
import { isSoftwareRenderer, rendererName } from "./graphics/renderer";
import { PROFILES, type Graphics } from "./graphics/policy";
import type { AvailableModel } from "./hardware/loadModel";
import { bakedGeometry, storedDigests } from "./hardware/models/geometryMetadata";
import { preloadStartupPoster, readStartupPoster, releaseStartupPoster, saveStartupPoster, startupPosterSpec } from "./hardware/startupPoster";
import type { Hardware } from "./store/profile";
import { hasOfflineUpdate, prepareOfflineConsole, subscribeOfflineUpdate } from "./offline";

let startupSpeculation: AbortController | undefined;
let returningStartup = false;

async function prepareScene(speculative: boolean) {
  const hardware = useStore.getState().hardware;
  const { renderer: imports, geometry } = loadSceneModules();
  const { loadModel, loadedModel } = await geometry;
  const { prefs, effective } = useGraphics.getState();
  const returning = returningStartup && effective.detail === "final";
  const cancellable = speculative && effective.detail === "final" && prefs.preset === "auto" && prefs.overrides.detail !== "final";
  if (cancellable) startupSpeculation = new AbortController();
  const initial = loadModel(hardware.model, effective.detail, imports, startupSpeculation?.signal);
  if (cancellable) {
    const finished = () => { startupSpeculation = undefined; };
    void initial.final.then(finished, finished);
  }
  // A returning Canvas can prepare its context while the cached shapes arrive.
  // TexturedStage subscribes to the same task, including any load failure.
  if (returning) void initial.first.catch(() => {});
  const [[{ Canvas }, { FOV, Stage }, three]] = await Promise.all([imports, returning ? undefined : initial.first]);
  type Textures = Pick<ComponentProps<typeof Stage>, "topTexture" | "bottomTexture">;
  type SceneProps = Omit<ComponentProps<typeof Stage>, keyof Textures | "model" | "hardware" | "preview" | "detail" | "presentWarmFrame">;
  let presentWarmFrame = returning;

  function TexturedStage(props: SceneProps) {
    const requested = useStore((s) => s.hardware);
    const detail = useGraphics((s) => s.effective.detail);
    const last = useRef<AvailableModel & { hardware: Hardware; detail: Graphics["detail"] }>(null);
    const next = loadedModel(requested.model, detail);
    const displayed = next ? { hardware: requested, detail, ...next } : last.current;
    const [, update] = useState(0);
    const [failure, setFailure] = useState<{ model: typeof hardware.model; error: Error }>();
    useLayoutEffect(() => { last.current = displayed; });
    useEffect(() => {
      if (next && (detail === "low" || !next.preview)) return;
      let cancelled = false;
      const task = returning && requested.model === hardware.model && detail === effective.detail
        ? initial : loadModel(requested.model, detail);
      const refresh = () => { if (!cancelled) update((value) => value + 1); };
      void task.first.then(refresh, () => {});
      void task.final.then(refresh, (error: unknown) => {
        if (!cancelled && useStore.getState().hardware.model === requested.model) {
          setFailure({ model: requested.model, error: error instanceof Error ? error : new Error(String(error)) });
        }
      });
      return () => { cancelled = true; };
    }, [requested.model, detail, next]);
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
    if (failure && failure.model === requested.model) throw failure.error;
    return textures && displayed ? <Stage {...props} {...textures}
      hardware={displayed.hardware} model={displayed.definition} preview={displayed.preview} detail={displayed.detail}
      presentWarmFrame={presentWarmFrame && displayed.hardware.model === hardware.model && !displayed.preview}
      onFirstDraw={(canvas, shown, quality) => {
        presentWarmFrame = false;
        props.onFirstDraw(canvas, shown, quality);
      }} /> : null;
  }

  const initialCamera = { fov: FOV, position: [0, 30, 20] as [number, number, number], near: 0.5, far: 400 };
  return function ConsoleScene(props: SceneProps) {
    const graphics = useGraphics((s) => s.effective);
    // WebGL context attributes are immutable. Keep the current game and camera alive.
    const [antialias] = useState(graphics.antialias);
    return (
      <Canvas
        className="stage"
        frameloop="never"
        shadows={graphics.shadows === "dynamic"}
        dpr={[1, graphics.dpr]}
        camera={initialCamera}
        gl={{ antialias, powerPreference: "high-performance" }}
      >
        <Suspense fallback={null}>
          <TexturedStage {...props} />
        </Suspense>
      </Canvas>
    );
  };
}

let scenePreparation: ReturnType<typeof prepareScene> | undefined;
const loadScene = (speculative = false) => scenePreparation ??= prepareScene(speculative);
type PreparedScene = Awaited<ReturnType<typeof prepareScene>>;

function StartupScene({ canRender, ...props }: Omit<ComponentProps<PreparedScene>, "onFirstDraw"> & { canRender: boolean }) {
  const hardware = useStore((s) => s.hardware);
  const orientation = useStore((s) => s.orientation);
  const theme = useThemeMode();
  const room = useRoom(s => s.room);
  const library = useLibrary((s) => s.error || s.cartridges.length || s.insertedId ? "occupied" : s.loaded ? "empty" : "loading");
  const mayShowPoster = library !== "occupied" && room === "minimal";
  const canShowPoster = library === "empty" && room === "minimal";
  const [live, setLive] = useState(false);
  const [keepPoster, setKeepPoster] = useState(true);
  const [spec, setSpec] = useState<ReturnType<typeof startupPosterSpec>>();
  const [poster, setPoster] = useState<{ key: string; url: string }>();
  const [prepared, setPrepared] = useState<{ scene: PreparedScene } | { error: Error }>();
  const { lidOpen } = props;
  useEffect(() => {
    if (!canRender) return;
    let active = true;
    // Wait for the scene off the render path. Suspending an already visible
    // shell can delay the first live frame after the geometry is ready.
    void loadScene().then(
      (scene) => { if (active) setPrepared({ scene }); },
      (error: unknown) => { if (active) setPrepared({ error: error instanceof Error ? error : new Error(String(error)) }); },
    );
    return () => { active = false; };
  }, [canRender]);
  useLayoutEffect(() => {
    if (!mayShowPoster || !keepPoster) {
      setSpec(undefined);
      return;
    }
    const measure = () => {
      const next = startupPosterSpec(hardware, orientation, theme, lidOpen);
      setSpec((previous) => previous?.key === next.key ? previous : next);
    };
    // The first observer delivery measures the mounted HUD after layout.
    const observer = new ResizeObserver(measure);
    for (const element of document.querySelectorAll(".app, .hud")) observer.observe(element);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [mayShowPoster, hardware, keepPoster, lidOpen, orientation, theme]);
  const liveRef = useRef(false);
  const storedPosterKey = useRef<string | null | undefined>(undefined);
  useLayoutEffect(() => {
    if (!spec || liveRef.current) return;
    let cancelled = false;
    let objectUrl: string | undefined;
    void readStartupPoster(spec.key).then((saved) => {
      if (cancelled) return;
      if (saved) storedPosterKey.current = saved.key;
      if (liveRef.current) return;
      if (saved?.blob) objectUrl = URL.createObjectURL(saved.blob);
      const url = objectUrl ?? spec.stock;
      if (url) setPoster({ key: spec.key, url });
    });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [spec]);
  useEffect(() => {
    if (!live) return;
    const timer = setTimeout(() => setKeepPoster(false), 150);
    return () => clearTimeout(timer);
  }, [live]);
  function onFirstDraw(canvas: HTMLCanvasElement, shown: Hardware, quality: "preview" | Graphics["detail"]) {
    if (!liveRef.current) {
      liveRef.current = true;
      releaseStartupPoster();
      setLive(true);
    }
    if (quality !== "final" || !canShowPoster || system.power !== "off" || system.cartridge || shown !== hardware) return;
    // Capture is opportunistic. Skip it if IndexedDB has not confirmed a miss yet.
    if (storedPosterKey.current === undefined) return;
    const graphics = useGraphics.getState().effective;
    if (graphics.shadows !== PROFILES.high.shadows || graphics.reflections !== PROFILES.high.reflections ||
      graphics.anisotropy !== PROFILES.high.anisotropy || !canvas.getContext("webgl2")?.getContextAttributes()?.antialias) return;
    const current = startupPosterSpec(hardware, orientation, theme, lidOpen);
    if (storedPosterKey.current === current.key) return;
    if (canvas.width === Math.floor(current.width * current.dpr) && canvas.height === Math.floor(current.height * current.dpr)) {
      saveStartupPoster(canvas, current.key);
    }
  }
  if (prepared && "error" in prepared) throw prepared.error;
  const Scene = prepared?.scene;
  return (
    <main className={`startup-scene${live ? " live" : ""}`} aria-label="3D console">
      {canShowPoster && keepPoster && poster && poster.key === spec?.key && (
        <img className="scene-poster" ref={(img) => img?.setAttribute("elementtiming", "console-poster")}
          src={poster.url} alt="" aria-hidden="true" decoding="async" fetchPriority="high" />
      )}
      {canRender && Scene && <Scene {...props} onFirstDraw={onFirstDraw} />}
    </main>
  );
}

function hasStoredModelHint(model: Hardware["model"]) {
  const asset = bakedGeometry(model);
  return !!asset && storedDigests().has(asset.digest);
}

export function prepareReturningScene() {
  const { view, hardware } = useStore.getState();
  if (view !== "3d" || !hasStoredModelHint(hardware.model)) return;
  // Imports and the detached probe do no device storage work. Reads wait for the lease.
  loadSceneModules();
  if (useGraphics.getState().effective.detail === "final") return hasWebGL();
}

export function preloadSavedScene(webgl: boolean | undefined) {
  const { view, hardware } = useStore.getState();
  if (view !== "3d" || webgl === false) return;
  if (!hasStoredModelHint(hardware.model)) {
    void loadScene(true).catch(() => {});
    return;
  }
  if (useRoom.getState().room === "minimal") preloadStartupPoster();
  if (webgl !== true || useGraphics.getState().effective.detail !== "final") return;

  // The detached probe has confirmed final detail. Start the model's normal
  // cache read alongside the returning Canvas.
  returningStartup = true;
  void loadScene().catch(() => {});
}

class SceneBoundary extends Component<{ children: ReactNode; onError(): void }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch() {
    noteFeedbackError("renderer");
    this.props.onError();
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

function hasWebGL() {
  try {
    const c = document.createElement("canvas");
    // Match the 3D Canvas adapter. Flat View only needs a capability check.
    const options: WebGLContextAttributes | undefined = useStore.getState().view === "3d" ? { powerPreference: "high-performance" } : undefined;
    const gl = c.getContext("webgl2", options) || c.getContext("webgl", options);
    if (options && gl && isSoftwareRenderer(rendererName(gl))) {
      applyGpuTier(0);
      if (useGraphics.getState().effective.detail === "low") {
        startupSpeculation?.abort();
        // The loader removes this slot when it takes ownership of the fetch.
        const preload = window.__dualscreenGeometryPreload;
        if (preload) {
          delete window.__dualscreenGeometryPreload;
          preload.controller.abort();
        }
      }
    }
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    return !!gl;
  } catch {
    return false;
  }
}

export default function App({ initialWebGL }: { initialWebGL?: boolean }) {
  useModalBackdrop();
  const view = useStore((s) => s.view);
  useThemeDocument(useThemeMode());
  const setView = useStore((s) => s.setView);
  const [viewKey, setViewKey] = useState(0);
  const [lidOpen, setLidOpen] = useState(true);
  const [webgl, setWebGL] = useState(initialWebGL);
  const flat = view === "flat" || webgl === false;
  const waitingUpdate = useSyncExternalStore(subscribeOfflineUpdate, hasOfflineUpdate);
  const preview = /^dualscreen-space-preview\.[^.]+\.workers\.dev$/.test(location.hostname);
  // Give the browser a paint before creating a cold GL context.
  useEffect(() => {
    if (initialWebGL !== undefined) return;
    const check = () => setWebGL(hasWebGL());
    let probe = 0;
    const first = requestAnimationFrame(() => {
      probe = requestAnimationFrame(() => {
        // Let a returning console show its matched saved frame before the GL probe.
        if (document.querySelector('.scene-poster[src^="blob:"]')) probe = requestAnimationFrame(check);
        else check();
      });
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(probe);
    };
  }, []);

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

  // Entering Flat View opens the lid.
  useEffect(() => {
    if (flat) {
      system.setLid(true);
      prepareOfflineConsole(null);
    }
  }, [flat]);

  return (
    <div className="app">
      {flat ? (
        <FlatView />
      ) : (
        <SceneBoundary onError={() => setWebGL(false)}>
          <StartupScene canRender={webgl === true} viewKey={viewKey} lidOpen={lidOpen}
            onLidToggle={() => setLidOpen((o) => !o)} cartridgeShelf={cartridgeShelf} />
        </SceneBoundary>
      )}
      <Hud focusCamera={() => setViewKey(key => key + 1)} lidOpen={lidOpen} setLidOpen={setLidOpen} webgl={webgl === true}>
        <People />
        <Scrapbook />
        <Games physical={{ get current() { return flat ? null : shelfControls.current; } } as React.RefObject<InsertRequest | null>} />
      </Hud>
      <SoundUnlock />
      {waitingUpdate && !preview && <p className="offline-update" role="status">Update ready. Close each {PRODUCT_NAME} tab or app window, then reopen.</p>}
    </div>
  );
}
