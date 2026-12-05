import { useEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from "react";
import { PRODUCT_NAME } from "../brand";
import { useCameraLock } from "../hardware/cameraLock";
import { Feedback } from "../feedback/Feedback";
import { noteFeedbackError } from "../feedback/recentErrors";
import { MODEL_NAMES, MODEL_SHELLS, isCustomShell } from "../hardware/palettes";
import { system } from "../os/System";
import { useStore, type ConsoleModel } from "../store/profile";
import { InviteControls } from "./InviteControls";
import { ChatControls } from "./ChatControls";
import { AccessoryPicker } from "../hardware/accessories/AccessoryPicker";
import type { Orientation } from "../orientation";
import { useThemeMode, type Appearance } from "./theme";
import { PublicRoomsEntry } from "../publicRooms/PublicRoomsEntry";
import { PublicGuestDataEntry } from "../publicRooms/PublicGuestDataEntry";
import { SetupEntry } from "./SetupEntry";

const ORIENTATIONS = [
  { id: "normal", text: "Normal", label: "Normal orientation" },
  { id: "book-right", text: "Book R", label: "Book R, touch screen on the right" },
  { id: "book-left", text: "Book L", label: "Book L, touch screen on the left" },
] as const satisfies readonly { id: Orientation; text: string; label: string }[];
const APPEARANCES = ["system", "light", "dark"] as const satisfies readonly Appearance[];

function moveRadio(event: KeyboardEvent<HTMLSpanElement>, index: number, count: number) {
  if (event.key === "Enter" || event.key === " ") event.stopPropagation();
  const forward = event.key === "ArrowRight" || event.key === "ArrowDown";
  const backward = event.key === "ArrowLeft" || event.key === "ArrowUp";
  if (!forward && !backward) return;
  event.preventDefault();
  event.stopPropagation();
  const next = (index + (forward ? 1 : -1) + count) % count;
  event.currentTarget.querySelectorAll("button")[next]?.focus();
  return next;
}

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
  const modelPicker = useRef<HTMLSelectElement>(null);
  const power = useSyncExternalStore(
    (cb) => system.subscribe(cb),
    () => system.power,
  );
  const appearance = useStore((s) => s.appearance);
  const setAppearance = useStore((s) => s.setAppearance);
  const oled = useStore((s) => s.oled);
  const setOled = useStore((s) => s.setOled);
  const themeMode = useThemeMode();
  const warmPicker = (direction = 1) => {
    if (view === "3d") void import("../hardware/loadModel")
      .then(({ warmModelPicker }) => warmModelPicker(hw.model, direction)).catch(() => {});
  };
  const [GraphicsSettings, setGraphicsSettings] = useState<typeof import("./GraphicsSettings").default>();
  const [graphicsError, setGraphicsError] = useState(false);
  async function openGraphics() {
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
    document.addEventListener("focusin", revealFlatPad);
    return () => document.removeEventListener("focusin", revealFlatPad);
  }, [menuOpen]);

  return (
    <div className="hud">
      {view === "3d" && (
        <>
          <button type="button" onClick={focusCamera} title="Return the camera to the screens">Focus</button>
          <button type="button" className={cameraLocked ? "on" : ""} aria-pressed={cameraLocked} onClick={toggleCameraLock}>Lock camera</button>
          <button onClick={() => setLidOpen(!lidOpen)} title="Open or close the lid">
            {lidOpen ? "Close lid" : "Open lid"}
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
            {text}
          </button>
        ))}
      </span>
      <button className="menu-toggle" ref={menuButton} type="button" aria-expanded={menuOpen}
        aria-controls="side-menu" data-testid="side-menu-toggle" onClick={() => setMenuOpen(open => !open)}>Menu</button>
      <aside id="side-menu" className="side-menu" aria-label="Console menu" hidden={!menuOpen} ref={sideMenu}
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
        <SetupEntry fallback={modelPicker} />
        <select ref={modelPicker} value={hw.model} onChange={(e) => setHardware({ model: e.target.value as ConsoleModel })} aria-label="Console model"
          onPointerEnter={() => warmPicker()}
          onPointerDown={() => warmPicker()}
          onFocus={() => warmPicker()}
          onKeyDown={(event) => {
            if (event.key === "ArrowUp") warmPicker(-1);
          }}
          onBlur={() => { if (view === "3d") void import("../hardware/loadModel").then(({ clearPickerIntent }) => clearPickerIntent()).catch(() => {}); }}>
          {Object.entries(MODEL_NAMES).map(([id, name]) => (
            <option key={id} value={id}>{name}</option>
          ))}
        </select>
        <select value={hw.shell} onChange={(e) => setHardware({ shell: e.target.value })} aria-label="Console colour">
          {isCustomShell(hw.shell) && <option value={hw.shell}>Custom {hw.shell}</option>}
          {Object.entries(MODEL_SHELLS[hw.model]).map(([id, s]) => (
            <option key={id} value={id}>
              {s.name}
            </option>
          ))}
        </select>
        {view === "3d" && webgl && <AccessoryPicker />}
        <span className="appearance" role="radiogroup" aria-label="Appearance" onKeyDown={(e) => {
          const next = moveRadio(e, APPEARANCES.indexOf(appearance), APPEARANCES.length);
          if (next !== undefined) setAppearance(APPEARANCES[next]);
        }}>
          {APPEARANCES.map((a) => (
            <button key={a} type="button" role="radio" aria-checked={appearance === a} tabIndex={appearance === a ? 0 : -1} className={appearance === a ? "on" : ""}
              onClick={() => setAppearance(a)} data-testid={`appearance-${a}`}
              title={a === "system" ? "Follow your device's light or dark setting" : `Always ${a}`}>
              {a === "system" ? "System" : a === "light" ? "Light" : "Dark"}
            </button>
          ))}
        </span>
        <button className={`oled${oled ? " on" : ""}`} aria-pressed={oled} onClick={() => setOled(!oled)} data-testid="appearance-oled"
          disabled={themeMode === "light"}
          title={themeMode === "light" ? "OLED applies in dark mode" : "True black around the console, so OLED pixels switch off"}>
          OLED
        </button>
        {import.meta.env.VITE_PUBLIC_ROOMS === "true" ? <PublicRoomsEntry /> : <PublicGuestDataEntry />}
        <ChatControls />
        {view === "3d" && webgl && <>
          <button type="button" aria-haspopup="dialog" onClick={() => void openGraphics()}
            onKeyDown={(event) => event.stopPropagation()}>Graphics</button>
          {GraphicsSettings && <GraphicsSettings close={() => setGraphicsSettings(undefined)} />}
          {graphicsError && <p role="alert">Graphics settings could not load. Reconnect and try again.</p>}
        </>}
        {children}
        <InviteControls menuButton={menuButton} openLid={() => {
          if (view === "flat") system.setLid(true);
          setLidOpen(true);
        }} />
        <footer className="disclaimer">
          <a href="/licenses/index.html" title="Licences and attribution" aria-label={`${PRODUCT_NAME} licences and attribution`}>
            {PRODUCT_NAME}
          </a>{" · "}DualScreen Space is independently developed and unaffiliated with Nintendo.{" · "}<Feedback />
        </footer>
      </aside>
    </div>
  );
}
