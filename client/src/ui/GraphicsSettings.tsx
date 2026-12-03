import { useLayoutEffect, useRef, useState } from "react";
import { OPTIONS, PRESETS, PROFILES, type Graphics, type Preset } from "../graphics/policy";
import { saveGraphics, useGraphics } from "../graphics/store";
import "./graphics.css";

const labels: Record<keyof Graphics, string> = {
  detail: "Model detail", shadows: "Shadows", dpr: "Pixel ratio limit", reflections: "Reflection resolution",
  anisotropy: "Texture anisotropy limit", antialias: "Antialiasing", fps: "Frame rate limit", physics: "Accessory physics",
};
function title(value: string) { return value.charAt(0).toUpperCase() + value.slice(1); }
function optionLabel(key: keyof Graphics, value: Graphics[keyof Graphics]) {
  if (key === "reflections") return `${value} px`;
  if (key === "fps") return `${value} fps`;
  if (key === "dpr" || key === "anisotropy") return `${value}×`;
  if (key === "shadows") return { dynamic: "Cached dynamic", contact: "Contact only", off: "Off" }[String(value)];
  if (key === "antialias") return value ? "On" : "Off";
  return title(String(value));
}

export default function GraphicsSettings({ close }: { close(): void }) {
  const [Controls, setControls] = useState<typeof import("../environments/EnvironmentControls").default>();
  const [roomError, setRoomError] = useState(false);
  async function openEnvironments() {
    try {
      const { default: Panel } = await import("../environments/EnvironmentControls");
      setControls(() => Panel);
      setRoomError(false);
    } catch { setRoomError(true); }
  }
  const ref = useRef<HTMLDialogElement>(null);
  const { prefs, automatic } = useGraphics();
  const profile = PROFILES[prefs.preset === "auto" ? automatic : prefs.preset];
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog ref={ref} className="graphics-dialog" aria-labelledby="graphics-title"
    onCancel={close} onKeyDown={(event) => event.stopPropagation()}>
    <header><h2 id="graphics-title">Graphics</h2><button type="button" onClick={close} aria-label="Close graphics settings">Close</button></header>
    <label>Preset <select value={prefs.preset} onChange={(event) => saveGraphics({ preset: event.target.value as Preset, overrides: {} })}>
      {PRESETS.map((preset) => <option key={preset} value={preset}>{title(preset)}</option>)}
    </select></label>
    {prefs.preset === "auto" && <p role="status">Auto is using {title(automatic)}.</p>}
    <details onToggle={e => { if (e.currentTarget.open && !Controls) void openEnvironments(); }}>
      <summary>Environments</summary>
      {Controls ? <Controls /> : roomError ? <p role="alert">Environment settings could not load. <button onClick={() => void openEnvironments()}>Retry</button></p> : <p role="status">Loading…</p>}
    </details>
    <details><summary>Advanced</summary>
      {(Object.keys(OPTIONS) as (keyof Graphics)[]).map((key) => {
        const values: readonly Graphics[keyof Graphics][] = OPTIONS[key];
        const override = prefs.overrides[key];
        return <label key={key}>{labels[key]}<select value={override === undefined ? "" : String(override)} onChange={(event) => {
          const overrides = { ...prefs.overrides };
          const value = values.find((item) => String(item) === event.target.value);
          if (value === undefined) delete overrides[key];
          else Object.assign(overrides, { [key]: value });
          saveGraphics({ ...prefs, overrides });
        }}>
          <option value="">Preset ({optionLabel(key, profile[key])})</option>
          {values.map((value) => <option value={String(value)} key={String(value)}>{optionLabel(key, value)}</option>)}
        </select></label>;
      })}
      <p>Antialiasing takes effect the next time you open 3D view.</p>
    </details>
  </dialog>;
}
