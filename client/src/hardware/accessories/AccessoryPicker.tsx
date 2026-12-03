import { useEffect, useId, useRef, useState } from "react";
import { useStore } from "../../store/profile";
import { CHARMS, MAX_CHARMS, STICKERS, STRAPS, isAccessoryId, type CharmId, type StickerId } from "./catalog";
import "./picker.css";

export function AccessoryPicker() {
  const { charms, stickers, strap } = useStore((s) => s.hardware);
  const setHardware = useStore((s) => s.setHardware);
  const [open, setOpen] = useState(false);
  const [Configurations, setConfigurations] = useState<typeof import("../../configurations/ConfigurationPanel").ConfigurationPanel>();
  const [loadError, setLoadError] = useState(false);
  const [Photography, setPhotography] = useState<typeof import("../../photography/PhotoPanel").PhotoPanel>();
  const [photoError, setPhotoError] = useState(false);
  const photoButton = useRef<HTMLButtonElement>(null);
  const configButton = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const root = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  return (
    <div ref={root} className="accessory-picker" onKeyDown={(e) => {
      e.stopPropagation(); // Keep the emulated console from consuming picker keystrokes.
      if (open && e.key === "Escape") {
        setOpen(false);
        toggle.current?.focus();
      }
    }}>
      <button type="button" ref={toggle} className={open ? "on" : ""} aria-expanded={open} aria-controls={panelId}
        onClick={() => setOpen((wasOpen) => !wasOpen)}>
        Accessories
      </button>
      {open && (
        <section className="accessory-panel" id={panelId} aria-label="Console accessories">
          <fieldset>
            <legend>Charms <span>{charms.length}/{MAX_CHARMS}</span></legend>
            <div className="accessory-options">
              {(Object.keys(CHARMS) as CharmId[]).map((id) => {
                const selected = charms.includes(id);
                return (
                  <button type="button" key={id} aria-pressed={selected} disabled={!selected && charms.length >= MAX_CHARMS}
                    onClick={() => setHardware({ charms: selected ? charms.filter((saved) => saved !== id) : [...charms, id] })}>
                    {CHARMS[id]}
                  </button>
                );
              })}
            </div>
          </fieldset>
          <label className="accessory-strap">
            Wrist strap
            <select value={strap ?? ""} onChange={(e) => {
              const id = e.target.value;
              setHardware({ strap: isAccessoryId(STRAPS, id) ? id : null });
            }}>
              <option value="">None</option>
              {Object.entries(STRAPS).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
          <fieldset>
            <legend>Lid stickers</legend>
            <div className="accessory-options">
              {(Object.keys(STICKERS) as StickerId[]).map((id) => {
                const selected = stickers.includes(id);
                return (
                  <button type="button" key={id} aria-pressed={selected}
                    onClick={() => setHardware({ stickers: selected ? stickers.filter((saved) => saved !== id) : [...stickers, id] })}>
                    {STICKERS[id]}
                  </button>
                );
              })}
            </div>
          </fieldset>
          <button type="button" ref={configButton} aria-haspopup="dialog" onClick={() => {
            const button = configButton.current;
            setLoadError(false);
            void import("../../configurations/ConfigurationPanel").then(
              ({ ConfigurationPanel }) => { if (configButton.current === button) setConfigurations(() => ConfigurationPanel); },
              () => { if (configButton.current === button) setLoadError(true); },
            );
          }}>Saved consoles</button>
          {loadError && <p role="alert">Couldn’t open saved consoles. Reconnect and try again.</p>}
          <button type="button" ref={photoButton} aria-haspopup="dialog" onClick={() => {
            const button = photoButton.current;
            setPhotoError(false);
            void import("../../photography/PhotoPanel").then(
              ({ PhotoPanel }) => { if (button === photoButton.current) setPhotography(() => PhotoPanel); },
              () => { if (button === photoButton.current) setPhotoError(true); },
            );
          }}>Photograph console</button>
          {photoError && <p role="alert">Couldn’t open photography. Reconnect and try again.</p>}
          <p className="accessory-hint">Rotate in Inspect to see the back of the lid.</p>
        </section>
      )}
      {Photography && <Photography close={() => { setPhotography(undefined); photoButton.current?.focus(); }} />}
      {Configurations && <Configurations close={() => { setConfigurations(undefined); configButton.current?.focus(); }} />}
    </div>
  );
}
