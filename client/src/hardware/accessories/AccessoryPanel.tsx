import { useRef, useState, type ComponentType } from "react";
import { useStore } from "../../store/profile";
import { toggleStylus, useStylusRemoved } from "../stylus";
import { CHARMS, MAX_CHARMS, STICKERS, STRAPS, isAccessoryId, type CharmId, type StickerId } from "./catalog";
import "./picker.css";

type Dialog = ComponentType<{ close(): void }>;

export function AccessoryPanel() {
  const { charms, stickers, strap } = useStore((s) => s.hardware);
  const removed = useStylusRemoved();
  const setHardware = useStore((s) => s.setHardware);
  const [Panel, setPanel] = useState<Dialog>();
  const [loadError, setLoadError] = useState(false);
  const activeButton = useRef<HTMLButtonElement | null>(null);

  async function launch(button: HTMLButtonElement, load: () => Promise<Dialog>) {
    activeButton.current = button;
    setLoadError(false);
    try {
      const View = await load();
      if (activeButton.current === button && button.isConnected) setPanel(() => View);
    } catch {
      if (activeButton.current === button && button.isConnected) setLoadError(true);
    }
  }

  return <>
    <section className="accessory-panel" aria-label="Console accessories">
      {removed !== undefined && <button type="button" onClick={toggleStylus}>
        {removed ? "Return stylus" : "Remove stylus"}
      </button>}
      <div className="accessory-trays">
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
      </div>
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
      <div className="accessory-tools">
        <button type="button" aria-haspopup="dialog" onClick={(e) => void launch(e.currentTarget,
          () => import("./ShellEditor").then((m) => m.ShellEditor))}>Design shell</button>
        <button type="button" aria-haspopup="dialog" onClick={(e) => void launch(e.currentTarget,
          () => import("../../configurations/ConfigurationPanel").then((m) => m.ConfigurationPanel))}>Saved consoles</button>
        <button type="button" aria-haspopup="dialog" onClick={(e) => void launch(e.currentTarget,
          () => import("../../photography/PhotoPanel").then((m) => m.PhotoPanel))}>Photograph console</button>
      </div>
      {loadError && <p role="alert">Couldn’t open. Try again.</p>}
      <p className="accessory-hint">Orbit to see the back of the lid.</p>
    </section>
    {Panel && <Panel close={() => { setPanel(undefined); activeButton.current?.focus(); }} />}
  </>;
}
