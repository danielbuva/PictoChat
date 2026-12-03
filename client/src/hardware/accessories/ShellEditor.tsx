import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { useStore } from "../../store/profile";
import { FRONT, W } from "../dims";
import { DS_DIMENSIONS, DSI_DIMENSIONS, DSI_XL_DIMENSIONS } from "../models/dimensions";
import { MODEL_NAMES, MODEL_SHELLS, isCustomShell, resolveShell } from "../palettes";
import { STICKERS, type StickerId } from "./catalog";
import type { StickerPlacement, StickerTransform } from "./placement";
import { defaultTransform, drawSticker } from "./stickerArt";
import "./shellEditor.css";

const dimensions = { lite: undefined, phat: DS_DIMENSIONS, dsi: DSI_DIMENSIONS, dsixl: DSI_XL_DIMENSIONS };
const ids = Object.keys(STICKERS) as StickerId[];
const bound = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 1000) / 1000;

export function ShellEditor({ close }: { close(): void }) {
  const [initial] = useState(() => useStore.getState().hardware);
  const [shell, setShell] = useState(initial.shell);
  const [stickers, setStickers] = useState(initial.stickers);
  const [placement, setPlacement] = useState<StickerPlacement>(initial.stickerPlacement ?? {});
  const [selected, select] = useState<StickerId | undefined>(stickers.at(-1));
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ id: StickerId; pointer: number; dx: number; dy: number } | null>(null);
  const dims = dimensions[initial.model];
  const width = (dims?.width ?? W) - (initial.model === "phat" ? 0.46 : 0);
  const depth = dims ? dims.depth - dims.hingeRadius : FRONT;
  const color = resolveShell(initial.model, shell).shell;
  const active = selected && (placement[selected] ?? defaultTransform(selected));
  const index = selected ? stickers.indexOf(selected) : -1;

  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  useLayoutEffect(() => {
    const lid = canvas.current!;
    const g = lid.getContext("2d");
    if (!g) return;
    g.resetTransform();
    g.clearRect(0, 0, lid.width, lid.height);
    g.translate(lid.width, lid.height);
    g.scale(-lid.width / width, -lid.height / depth);
    for (const id of stickers) drawSticker(g, id, width, depth, placement[id]);
  }, [stickers, placement, width, depth]);

  function dismiss() { dialog.current?.close(); close(); }
  function transform(id: StickerId, patch: Partial<StickerTransform>) {
    setPlacement((all) => ({ ...all, [id]: { ...(all[id] ?? defaultTransform(id)), ...patch } }));
  }
  function point(e: PointerEvent<HTMLCanvasElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: (e.clientX - rect.left) / rect.width, y: (e.clientY - rect.top) / rect.height };
  }
  function start(e: PointerEvent<HTMLCanvasElement>) {
    if (!e.isPrimary || e.button !== 0) return;
    const p = point(e);
    const hit = [...stickers].reverse().find((id) => {
      const t = placement[id] ?? defaultTransform(id);
      return Math.hypot((t.x - p.x) * width, (t.y - p.y) * depth) <= 0.88 * t.scale;
    });
    const id = hit ?? selected;
    if (!id) return;
    const pos = placement[id] ?? defaultTransform(id);
    select(id);
    drag.current = { id, pointer: e.pointerId, dx: hit ? pos.x - p.x : 0, dy: hit ? pos.y - p.y : 0 };
    e.currentTarget.setPointerCapture(e.pointerId);
    if (!hit) transform(id, { x: bound(p.x), y: bound(p.y) });
  }
  function move(e: PointerEvent<HTMLCanvasElement>) {
    const held = drag.current;
    if (!held || e.pointerId !== held.pointer) return;
    const p = point(e);
    transform(held.id, { x: bound(p.x + held.dx), y: bound(p.y + held.dy) });
  }
  function toggle(id: StickerId) {
    if (stickers.includes(id)) {
      const next = stickers.filter((item) => item !== id);
      setStickers(next);
      if (id === selected) select(next.at(-1));
      setPlacement((all) => { const next = { ...all }; delete next[id]; return next; });
    } else { setStickers([...stickers, id]); select(id); }
  }
  function layer(direction: number) {
    const next = [...stickers];
    [next[index], next[index + direction]] = [next[index + direction], next[index]];
    setStickers(next);
  }

  return <dialog ref={dialog} className="shell-editor" aria-labelledby="shell-editor-title"
    onCancel={(e) => { e.preventDefault(); dismiss(); }} onKeyDown={(e) => e.stopPropagation()}>
    <h2 id="shell-editor-title">Design shell</h2>
    <p>{MODEL_NAMES[initial.model]} · Outer lid, hinge at top</p>
    <div className="shell-surface" style={{ backgroundColor: color, aspectRatio: width / depth }}>
      <canvas ref={canvas} width={800} height={Math.round(800 * depth / width)} tabIndex={0}
        aria-label="Sticker placement on outer lid" aria-describedby="shell-move-help"
        onPointerDown={start} onPointerMove={move} onLostPointerCapture={() => { drag.current = null; }}
        onKeyDown={(e) => {
          if (!selected || !active) return;
          const dx = Number(e.key === "ArrowRight") - Number(e.key === "ArrowLeft");
          const dy = Number(e.key === "ArrowDown") - Number(e.key === "ArrowUp");
          if (!dx && !dy) return;
          e.preventDefault();
          const step = e.shiftKey ? 0.05 : 0.01;
          transform(selected, { x: bound(active.x + dx * step), y: bound(active.y + dy * step) });
        }} />
      {active && <i aria-hidden="true" style={{ left: active.x * 100 + "%", top: active.y * 100 + "%", width: 100 * 2 * active.scale / width + "%" }} />}
    </div>
    <p id="shell-move-help">Drag a sticker or tap the lid to place the selected sticker. Arrow keys move it, and Shift moves it farther.</p>
    <div className="shell-colors">
      <label>Shell colour <input type="color" value={color} onChange={(e) => setShell(e.target.value)} /></label>
      <label>Finish <select value={shell} onChange={(e) => setShell(e.target.value)}>
        {isCustomShell(shell) && <option value={shell}>Custom {shell}</option>}
        {Object.entries(MODEL_SHELLS[initial.model]).map(([id, palette]) => <option value={id} key={id}>{palette.name}</option>)}
      </select></label>
    </div>
    <fieldset><legend>Lid stickers</legend><div className="shell-choices">{ids.map((id) =>
      <button type="button" key={id} aria-pressed={stickers.includes(id)} onClick={() => toggle(id)}>{STICKERS[id]}</button>)}</div></fieldset>
    {selected && active && <div className="shell-transform">
      <label>Selected sticker <select value={selected} onChange={(e) => select(e.target.value as StickerId)}>
        {stickers.map((id) => <option value={id} key={id}>{STICKERS[id]}</option>)}</select></label>
      <div className="shell-layers"><span>Layer {index + 1} of {stickers.length}</span>
        <button type="button" disabled={index === 0} onClick={() => layer(-1)}>Send backward</button>
        <button type="button" disabled={index === stickers.length - 1} onClick={() => layer(1)}>Bring forward</button>
      </div>
      <div className="shell-sliders">{([
        ["Horizontal position", "x", 0, 100, 100, "%"], ["Vertical position", "y", 0, 100, 100, "%"],
        ["Rotation", "rotation", -180, 180, 1, "°"], ["Scale", "scale", 50, 200, 100, "%"],
      ] as const).map(([label, key, min, max, multiplier, unit]) => <label key={key}>
        {label}<output>{Math.round(active[key] * multiplier)}{unit}</output>
        <input type="range" aria-label={label} min={min} max={max} value={Math.round(active[key] * multiplier)}
          onChange={(e) => transform(selected, { [key]: Number(e.target.value) / multiplier })} />
      </label>)}</div>
    </div>}
    <footer><button type="button" onClick={dismiss}>Cancel</button><button type="button" className="on" onClick={() => {
      useStore.getState().setHardware({ shell, stickers, stickerPlacement: placement }); dismiss();
    }}>Apply design</button></footer>
  </dialog>;
}
