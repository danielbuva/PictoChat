import { useEffect, useState, useSyncExternalStore } from "react";
import type { CameraMode } from "../hardware/Stage";
import { MODEL_NAMES, MODEL_SHELLS } from "../hardware/palettes";
import { system } from "../os/System";
import { useStore, type ConsoleModel } from "../store/profile";
import { currentSessionCode, inviteUrl } from "../apps/pictochat/session";
import { AccessoryPicker } from "../hardware/accessories/AccessoryPicker";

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
  const hw = useStore((s) => s.hardware);
  const setHardware = useStore((s) => s.setHardware);
  const power = useSyncExternalStore(
    (cb) => system.subscribe(cb),
    () => system.power,
  );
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
      <div className="hud" style={{ maxWidth: "min(100%, max(390px, calc(100% - 300px)))" }}>
        {view === "3d" && (
          <>
            <button className={mode === "play" ? "on" : ""} onClick={() => setMode("play")} title="Play view (also resets the camera). Right-drag to look around, middle or Shift+right-drag to pan, scroll to zoom.">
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
        <select value={hw.model} onChange={(e) => setHardware({ model: e.target.value as ConsoleModel })} aria-label="Console model">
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
      </div>
      <div className="session">
        <span title="Private session — only people with the link can join">
          🔒 <span className="session-label">Private session </span><b data-testid="session-code">{code}</b>
        </span>
        <button onClick={invite}>{copied ? "Link copied" : "Invite a friend"}</button>
      </div>
      <footer className="disclaimer">
        Unofficial fan recreation. Not affiliated with or endorsed by Nintendo.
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
