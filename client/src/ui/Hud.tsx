import { useEffect, useState, useSyncExternalStore } from "react";
import type { CameraMode } from "../hardware/Stage";
import { clearPickerIntent, warmModelPicker } from "../hardware/loadModel";
import { MODEL_NAMES, MODEL_SHELLS } from "../hardware/palettes";
import { system } from "../os/System";
import { useStore, type ConsoleModel } from "../store/profile";
import { currentSessionCode, inviteUrl } from "../apps/pictochat/session";
import { AccessoryPicker } from "../hardware/accessories/AccessoryPicker";
import type { Orientation } from "../orientation";
import { useThemeMode, type Appearance } from "./theme";

const ORIENTATIONS = [
  { id: "normal", text: "Normal", label: "Normal orientation" },
  { id: "book-right", text: "Book R", label: "Book orientation, touch screen on the right" },
  { id: "book-left", text: "Book L", label: "Book orientation, touch screen on the left" },
] as const satisfies readonly { id: Orientation; text: string; label: string }[];

/**
 * Minimal out-of-console controls: camera mode, lid, view, invite.
 * Kept small and physical-feeling; the console itself is the interface.
 */
export function Hud({
  mode,
  setMode,
  lidOpen,
  setLidOpen,
  webgl,
}: {
  mode: CameraMode;
  setMode(m: CameraMode): void;
  lidOpen: boolean;
  setLidOpen(o: boolean): void;
  webgl: boolean;
}) {
  const view = useStore((s) => s.view);
  const setView = useStore((s) => s.setView);
  const orientation = useStore((s) => s.orientation);
  const setOrientation = useStore((s) => s.setOrientation);
  const hw = useStore((s) => s.hardware);
  const setHardware = useStore((s) => s.setHardware);
  const power = useSyncExternalStore(
    (cb) => system.subscribe(cb),
    () => system.power,
  );
  const appearance = useStore((s) => s.appearance);
  const setAppearance = useStore((s) => s.setAppearance);
  const oled = useStore((s) => s.oled);
  const setOled = useStore((s) => s.setOled);
  const themeMode = useThemeMode();
  const [GraphicsSettings, setGraphicsSettings] = useState<typeof import("./GraphicsSettings").default>();
  const [graphicsError, setGraphicsError] = useState(false);
  async function openGraphics() {
    try {
      const { default: Settings } = await import("./GraphicsSettings");
      setGraphicsSettings(() => Settings);
      setGraphicsError(false);
    } catch {
      setGraphicsError(true);
    }
  }
  const [copied, setCopied] = useState(false);
  const code = currentSessionCode();

  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(t);
  }, [copied]);

  const invite = async () => {
    const url = inviteUrl(code);
    try {
      if (navigator.share && matchMedia("(pointer: coarse)").matches) await navigator.share({ title: "Join my PictoChat", url });
      else if (navigator.clipboard) await navigator.clipboard.writeText(url);
      // Plain http on the local network has neither share nor the clipboard API.
      else if (!legacyCopy(url)) window.prompt("Copy this link", url);
      setCopied(true);
    } catch {}
  };

  return (
    <>
      {power === "off" && (
        <button className="power-hint" onClick={() => system.powerOn()} data-testid="power-on">
          {view === "flat" ? "Power on" : hw.model === "lite" || hw.model === "phat"
            ? "Slide the power switch or press here"
            : "Press the power button or press here"}
        </button>
      )}
      <div className="hud">
        {view === "3d" && (
          <>
            <button className={mode === "play" ? "on" : ""} onClick={() => setMode("play")} title="Play view (also resets the camera). Right-drag (two-finger click-drag on a trackpad) to move the camera, Shift+right-drag or middle-drag to look around, scroll or pinch to zoom.">
              Play
            </button>
            <button className={mode === "inspect" ? "on" : ""} onClick={() => setMode("inspect")} title="Rotate and zoom the console">
              Inspect
            </button>
            <button onClick={() => setLidOpen(!lidOpen)} title="Open or close the lid">
              {lidOpen ? "Close lid" : "Open lid"}
            </button>
          </>
        )}
        {webgl && (
          <button onClick={() => setView(view === "3d" ? "flat" : "3d")} title="Switch between 3D and a flat, enlarged view" data-testid="toggle-view">
            {view === "3d" ? "Flat view" : "3D view"}
          </button>
        )}
        <select value={hw.model} onChange={(e) => setHardware({ model: e.target.value as ConsoleModel })} aria-label="Console model"
          onPointerEnter={() => { if (view === "3d") warmModelPicker(hw.model); }}
          onPointerDown={() => { if (view === "3d") warmModelPicker(hw.model); }}
          onFocus={() => { if (view === "3d") warmModelPicker(hw.model); }}
          onKeyDown={(event) => {
            if (event.key === "ArrowUp" && view === "3d") warmModelPicker(hw.model, -1);
          }}
          onBlur={clearPickerIntent}>
          {Object.entries(MODEL_NAMES).map(([id, name]) => (
            <option key={id} value={id}>{name}</option>
          ))}
        </select>
        <select value={hw.shell} onChange={(e) => setHardware({ shell: e.target.value })} aria-label="Console colour">
          {Object.entries(MODEL_SHELLS[hw.model]).map(([id, s]) => (
            <option key={id} value={id}>
              {s.name}
            </option>
          ))}
        </select>
        {view === "3d" && webgl && <AccessoryPicker />}
        <span className="orientation" role="radiogroup" aria-label="Console orientation" data-testid="orientation"
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") e.stopPropagation();
            const index = ORIENTATIONS.findIndex(({ id }) => id === orientation);
            const count = ORIENTATIONS.length;
            const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
            if (step === undefined) return;
            e.preventDefault();
            e.stopPropagation();
            const next = (index + step + count) % count;
            setOrientation(ORIENTATIONS[next].id);
            e.currentTarget.querySelectorAll("button")[next]?.focus();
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
        <span className="appearance" role="radiogroup" aria-label="Appearance">
          {(["system", "light", "dark"] as Appearance[]).map((a) => (
            <button key={a} role="radio" aria-checked={appearance === a} className={appearance === a ? "on" : ""}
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
      </div>
      {view === "3d" && webgl && <>
        <button type="button" className="graphics-trigger games-chip" aria-haspopup="dialog" onClick={() => void openGraphics()}
          onKeyDown={(event) => event.stopPropagation()}>Graphics</button>
        {GraphicsSettings && <GraphicsSettings close={() => setGraphicsSettings(undefined)} />}
        {graphicsError && <p className="graphics-error" role="alert">Graphics settings could not load. Reconnect and try again.</p>}
      </>}
      <div className="session">
        <span title="Private session — only people with the link can join">
          🔒 <span className="session-label">Private session </span><b data-testid="session-code">{code}</b>
        </span>
        <button onClick={invite}>{copied ? "Link copied" : "Invite a friend"}</button>
      </div>
      <footer className="disclaimer">
        <a href="/licenses/index.html" title="Licences and attribution" aria-label="Unofficial fan recreation, licences and attribution">
          Unofficial fan recreation.
        </a>{" "}Not affiliated with or endorsed by Nintendo.
      </footer>
    </>
  );
}

function legacyCopy(text: string) {
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.cssText = "position:fixed;opacity:0;top:0;left:0";
  document.body.appendChild(area);
  area.select();
  area.setSelectionRange(0, text.length);
  let ok = false;
  try { ok = document.execCommand("copy"); } catch {}
  area.remove();
  return ok;
}
