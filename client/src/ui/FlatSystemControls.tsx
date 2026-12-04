import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { system } from "../os/System";
import { getVolume, onVolume, setVolume } from "../os/sound";
import { isDSiModel } from "../os/types";
import type { ConsoleModel } from "../store/profile";

import "./flat-system-controls.css";

const subscribeToConsole = (listener: () => void) => system.subscribe(listener);

export function FlatSystemControls({ close, model }: { close(): void; model: ConsoleModel }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const power = useSyncExternalStore(subscribeToConsole, () => system.power);
  const lidOpen = useSyncExternalStore(subscribeToConsole, () => system.lidOpen);
  const volume = Math.round(useSyncExternalStore(onVolume, getVolume) * 100);
  const brightness = useSyncExternalStore(subscribeToConsole, () => system.brightness);
  const level = brightness + 1;
  const original = model === "phat";
  const levels = system.brightnessLevels;

  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);

  function dismiss() {
    dialog.current?.close();
    close();
  }

  return (
    <dialog ref={dialog} className="flat-system-dialog" aria-labelledby="flat-system-title"
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={(e) => { e.preventDefault(); dismiss(); }}>
      <header>
        <h2 id="flat-system-title">System controls</h2>
        <button type="button" onClick={dismiss} aria-label="Close system controls">Close</button>
      </header>
      <label>
        <span>Volume</span>
        <input type="range" min={0} max={100} value={volume} aria-valuetext={`${volume}%`}
          onChange={(e) => setVolume(e.currentTarget.valueAsNumber / 100)} />
        <span aria-hidden="true">{volume}%</span>
      </label>
      <label>
        <span>{original ? "Display light" : "Screen brightness"}</span>
        {original
          ? <input type="checkbox" checked={brightness === 1} onChange={(e) => system.setBrightness(Number(e.currentTarget.checked))} />
          : <input type="range" min={1} max={levels} value={level} aria-valuetext={`Level ${level} of ${levels}`}
              onChange={(e) => system.setBrightness(e.currentTarget.valueAsNumber - 1)} />}
        <span aria-hidden="true">{original ? (brightness ? "On" : "Off") : `${level} / ${levels}`}</span>
      </label>
      <div className="flat-system-actions">
        <button type="button" onClick={() => system.setLid(!lidOpen)}>{lidOpen ? "Close lid" : "Open lid"}</button>
        {power === "on" && isDSiModel(model) && <button type="button" onClick={() => {
          if (system.awake && !system.shuttingDownNow) system.transition("menu");
          dismiss();
        }}>Return to system menu</button>}
        {power !== "off" && <button type="button" onClick={() => {
          system.powerOff();
          dismiss();
        }}>Power off</button>}
      </div>
    </dialog>
  );
}
