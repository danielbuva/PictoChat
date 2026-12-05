import { lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { PRODUCT_NAME } from "../brand";
import { useCameraLock } from "../hardware/cameraLock";
import { Feedback } from "../feedback/Feedback";
import { noteFeedbackError } from "../feedback/recentErrors";
import { MODEL_NAMES } from "../hardware/palettes";
import { system } from "../os/System";
import { useStore, type ConsoleModel } from "../store/profile";
import { InviteControls } from "./InviteControls";
import { ChatControls } from "./ChatControls";
import { AccessoryPicker } from "../hardware/accessories/AccessoryPicker";
import type { Orientation } from "../orientation";
import { PublicRoomsEntry } from "../publicRooms/PublicRoomsEntry";
import { PublicGuestDataEntry } from "../publicRooms/PublicGuestDataEntry";
import { SetupEntry } from "./SetupEntry";
import { moveRadio } from "./moveRadio";
import { ShellSwatches } from "./ShellSwatches";
import { MenuSurface } from "./MenuSurface";
import "./hud.css";

const preferences = () => import("./MenuPreferences");
const ThemeMenu = lazy(() => preferences().then(({ ThemeMenu }) => ({ default: ThemeMenu })));
const FlatLayoutMenu = lazy(() => preferences().then(({ FlatLayoutMenu }) => ({ default: FlatLayoutMenu })));
const MODELS: ConsoleModel[] = ["phat", "lite", "dsi", "dsixl"];
const icons = { focus: "⊙", lock: "▣", normal: "▤", "book-right": "▥", "book-left": "◫", menu: "☰", lid: "⌃" };

function ToolbarLabel({ icon, children }: { icon: keyof typeof icons; children: ReactNode }) {
  return <><span className="toolbar-icon" aria-hidden="true">{icons[icon]}</span><span className="toolbar-label">{children}</span></>;
}

const ORIENTATIONS = [
  { id: "normal", text: "Normal", label: "Normal orientation" },
  { id: "book-right", text: "Book R", label: "Book R, touch screen on the right" },
  { id: "book-left", text: "Book L", label: "Book L, touch screen on the left" },
] as const satisfies readonly { id: Orientation; text: string; label: string }[];
export function Hud({
  focusCamera,
  lidOpen,
  setLidOpen,
  webgl,
  children,
}: {
  focusCamera(): void;
  lidOpen: boolean;
  setLidOpen(o: boolean): void;
  webgl: boolean;
  children: ReactNode;
}) {
  const { locked: cameraLocked, toggle: toggleCameraLock } = useCameraLock();
  const view = useStore((s) => s.view);
  const setView = useStore((s) => s.setView);
  const orientation = useStore((s) => s.orientation);
  const setOrientation = useStore((s) => s.setOrientation);
  const hw = useStore((s) => s.hardware);
  const setHardware = useStore((s) => s.setHardware);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const sideMenu = useRef<HTMLElement>(null);
  const modelPicker = useRef<HTMLButtonElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const [themeOpen, setThemeOpen] = useState(false);
  const [controlsOpen, setControlsOpen] = useState(false);
  const [Controls, setControls] = useState<typeof import("./Controls").default>();
  const [controlsError, setControlsError] = useState(false);

  function toggleControls() {
    setControlsOpen(!controlsOpen);
    if (!controlsOpen && !Controls) {
      setControlsError(false);
      void import("./Controls").then(({ default: Panel }) => setControls(() => Panel), () => setControlsError(true));
    }
  }
  const power = useSyncExternalStore(
    (cb) => system.subscribe(cb),
    () => system.power,
  );
  const warmPicker = (model: ConsoleModel) => {
    if (view === "3d" && model !== hw.model) void import("../hardware/loadModel")
      .then(({ warmModelPicker }) => warmModelPicker(hw.model, model)).catch(() => {});
  };
  const [GraphicsSettings, setGraphicsSettings] = useState<typeof import("./GraphicsSettings").default>();
  const [graphicsError, setGraphicsError] = useState(false);
  const [graphicsOpen, setGraphicsOpen] = useState(false);
  const graphicsTrigger = useRef<HTMLButtonElement>(null);
  function closeGraphics() {
    setGraphicsOpen(false);
    graphicsTrigger.current?.focus();
  }
  useEffect(() => { if (!menuOpen) setGraphicsOpen(false); }, [menuOpen, graphicsOpen]);
  async function openGraphics() {
    setGraphicsOpen(!graphicsOpen);
    if (graphicsOpen || GraphicsSettings) return;
    try {
      const { default: Settings } = await import("./GraphicsSettings");
      setGraphicsSettings(() => Settings);
      setGraphicsError(false);
    } catch {
      noteFeedbackError("graphics");
      setGraphicsError(true);
    }
  }

  useEffect(() => {
    if (!menuOpen) return;
    // Focus can enter from the browser chrome without a related blur target.
    function revealFlatPad({ target }: FocusEvent) {
      if (!(target instanceof HTMLElement) || !target.matches(".flat-controls .pad:focus-visible")) return;
      const area = sideMenu.current!.getBoundingClientRect();
      const pad = target.getBoundingClientRect();
      if (pad.left < area.right && pad.right > area.left && pad.top < area.bottom && pad.bottom > area.top) setMenuOpen(false);
    }
    let start: PointerEvent | undefined;
    function outside(event: Event) {
      const target = event.target;
      if (!(target instanceof Element)) return false;
      if (event.composedPath().includes(surface.current!) || target.closest("dialog[open]")) return false;
      return true;
    }
    function pointerDown(event: PointerEvent) {
      start = outside(event) && event.isPrimary && event.button === 0 ? event : undefined;
    }
    function pointerUp(event: PointerEvent) {
      if (start?.pointerId !== event.pointerId) return;
      const tap = Math.hypot(start.clientX - event.clientX, start.clientY - event.clientY) < 8;
      start = undefined;
      if (tap && outside(event)) setMenuOpen(false);
    }
    document.addEventListener("focusin", revealFlatPad);
    document.addEventListener("pointerdown", pointerDown, true);
    document.addEventListener("pointerup", pointerUp, true);
    return () => {
      document.removeEventListener("focusin", revealFlatPad);
      document.removeEventListener("pointerdown", pointerDown, true);
      document.removeEventListener("pointerup", pointerUp, true);
    };
  }, [menuOpen]);

  return (
    <div className="hud" data-console={hw.model}>
      {view === "3d" && (
        <>
          <button type="button" onClick={focusCamera} title="Return the camera to the screens"><ToolbarLabel icon="focus">Focus</ToolbarLabel></button>
          <button type="button" className={cameraLocked ? "on" : ""} aria-pressed={cameraLocked} onClick={toggleCameraLock}><ToolbarLabel icon="lock">Lock camera</ToolbarLabel></button>
          <button onClick={() => setLidOpen(!lidOpen)} title="Open or close the lid">
            <ToolbarLabel icon="lid">{lidOpen ? "Close lid" : "Open lid"}</ToolbarLabel>
          </button>
        </>
      )}
      <span className="orientation" role="radiogroup" aria-label="Console orientation" data-testid="orientation"
        onKeyDown={(e) => {
          const next = moveRadio(e, ORIENTATIONS.findIndex(({ id }) => id === orientation), ORIENTATIONS.length);
          if (next !== undefined) setOrientation(ORIENTATIONS[next].id);
        }}>
        {ORIENTATIONS.map(({ id, text, label }) => (
          <button key={id} type="button" role="radio" aria-label={label} title={label}
            aria-checked={orientation === id} tabIndex={orientation === id ? 0 : -1} className={orientation === id ? "on" : ""}
            onClick={(e) => {
              setOrientation(id);
              if (e.detail > 0) e.currentTarget.blur();
            }} data-testid={`orientation-${id}`}>
            <ToolbarLabel icon={id}>{text}</ToolbarLabel>
          </button>
        ))}
      </span>
      <div ref={surface} className="menu-surface" data-open={menuOpen}>
        <button className="menu-toggle" ref={menuButton} type="button" aria-expanded={menuOpen}
          aria-controls="side-menu" data-testid="side-menu-toggle" onClick={() => setMenuOpen(open => !open)}><ToolbarLabel icon="menu">Menu</ToolbarLabel></button>
        <MenuSurface open={menuOpen}>
          <aside id="side-menu" className="side-menu" aria-label="Console menu" aria-hidden={!menuOpen} ref={sideMenu}
            onKeyDownCapture={event => {
              if (event.key !== "Escape" || !(event.target instanceof Element) ||
                  event.target.closest('dialog, [role="dialog"], .accessory-panel, .games:has([aria-expanded="true"])')) return;
              event.preventDefault();
              event.stopPropagation();
              setMenuOpen(false);
              menuButton.current?.focus();
            }}>
            {power === "off" && <button type="button" data-testid="power-on" onClick={() => {
              system.powerOn();
              setMenuOpen(false);
              menuButton.current?.focus();
            }}>Power on</button>}
            {webgl && (
              <button onClick={() => setView(view === "3d" ? "flat" : "3d")} title="Switch between 3D and a flat, enlarged view" data-testid="toggle-view">
                {view === "3d" ? "Flat view" : "3D view"}
              </button>
            )}
            {view === "flat" && menuOpen && <Suspense><FlatLayoutMenu /></Suspense>}
            <SetupEntry fallback={modelPicker} />
            <div className="console-models" role="group" aria-label="Console model">
              {MODELS.map((id) => (
                <button key={id} type="button" ref={id === hw.model ? modelPicker : undefined}
                  aria-pressed={id === hw.model} data-testid={`console-model-${id}`}
                  onPointerEnter={() => warmPicker(id)} onFocus={() => warmPicker(id)}
                  onClick={() => setHardware({ model: id })}>{MODEL_NAMES[id]}</button>
              ))}
            </div>
            <ShellSwatches model={hw.model} shell={hw.shell} select={(shell) => setHardware({ shell })} />
            {view === "3d" && webgl && <AccessoryPicker />}
            <button type="button" aria-expanded={themeOpen} aria-controls="menu-theme" onClick={() => setThemeOpen(!themeOpen)}>Theme</button>
            {themeOpen && <Suspense><ThemeMenu /></Suspense>}
            <button type="button" aria-expanded={controlsOpen} aria-controls="menu-controls" onClick={toggleControls}>Controls settings</button>
            {controlsOpen && <section id="menu-controls" className="menu-section" aria-label="Controls settings"
              onKeyDown={(event) => event.stopPropagation()}>
              {Controls ? <Controls /> : controlsError ? <p role="alert">Couldn’t open controls settings. Try again.</p> : <p role="status">Loading controls…</p>}
            </section>}
            {import.meta.env.VITE_PUBLIC_ROOMS === "true" ? <PublicRoomsEntry /> : <PublicGuestDataEntry />}
            <ChatControls />
            {view === "3d" && webgl && <>
              <button type="button" ref={graphicsTrigger} aria-expanded={graphicsOpen} onClick={() => void openGraphics()}
                onKeyDown={(event) => event.stopPropagation()}>Graphics</button>
              {graphicsOpen && GraphicsSettings && <GraphicsSettings close={closeGraphics} />}
              {graphicsOpen && graphicsError && <p role="alert">Graphics settings could not load. Reconnect and try again.</p>}
            </>}
            {children}
            <InviteControls menuButton={menuButton} openLid={() => {
              if (view === "flat") system.setLid(true);
              setLidOpen(true);
            }} />
            <footer className="disclaimer">
              <div><a href="/licenses/index.html" title="Licences and attribution" aria-label={`${PRODUCT_NAME} licences and attribution`}>
                {PRODUCT_NAME}
              </a>{" · "}DualScreen Space is independently developed and unaffiliated with Nintendo.</div>
              <Feedback />
            </footer>
          </aside>
        </MenuSurface>
      </div>
    </div>
  );
}
