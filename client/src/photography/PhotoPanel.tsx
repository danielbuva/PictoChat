import { useEffect, useRef, useState } from "react";
import { FILE_PREFIX } from "../brand";
import { readPhotoSource } from "./source";
import { createStudio, LIGHTS, SIZES, type Lighting } from "./studio";
import "./photo.css";

function shareAvailable(file: File) {
  try { return typeof navigator.share === "function" && navigator.canShare?.({ files: [file] }) === true; }
  catch { return false; }
}

export function PhotoPanel({ close }: { close(): void }) {
  const panel = useRef<HTMLDialogElement>(null);
  const preview = useRef<HTMLCanvasElement>(null);
  const studio = useRef<ReturnType<typeof createStudio>>(undefined);
  const start = useRef<{ x: number; y: number } | null>(null);
  const revision = useRef(0);
  const [hidden, setHidden] = useState(false);
  const [lighting, setLighting] = useState<Lighting>("Studio");
  const [size, setSize] = useState(0);
  const [file, setFile] = useState<File>();
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    const dialog = panel.current!;
    dialog.showModal();
    try {
      const source = readPhotoSource();
      if (!source) throw new Error("The console is still loading. Close photography and try again.");
      studio.current = createStudio(source, preview.current!, () => {
        revision.current++;
        setFile(undefined); setMessage("");
      }, setError);
      setReady(true);
    } catch (error) { setError(error instanceof Error ? error.message : "The photo studio could not open."); }
    return () => {
      revision.current++;
      studio.current?.dispose();
      studio.current = undefined;
      dialog.close();
    };
  }, []);

  function dismiss() { panel.current?.close(); close(); }
  async function capture() {
    const current = studio.current;
    if (!current || busy) return;
    setBusy(true); setError(""); setFile(undefined);
    const version = revision.current;
    try {
      const blob = await current.capture();
      if (version === revision.current) {
        setFile(new File([blob], `${FILE_PREFIX}-console.png`, { type: "image/png" }));
        setMessage("Photo ready.");
      }
    } catch (error) { setError(error instanceof Error ? error.message : "Couldn’t capture this photo."); }
    finally { setBusy(false); }
  }
  function save(photo: File) {
    const url = URL.createObjectURL(photo);
    const a = document.createElement("a");
    a.href = url; a.download = photo.name;
    document.body.append(a);
    try { a.click(); setMessage("PNG download started."); }
    finally { a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
  }
  async function share(photo: File) {
    try { await navigator.share({ files: [photo], title: "My console" }); setMessage("Photo shared."); }
    catch (error) { if (!(error instanceof DOMException && error.name === "AbortError")) setError("Sharing is unavailable. Save the PNG to keep your photo."); }
  }
  function tools(visible: boolean) {
    setHidden(!visible);
    if (!visible) preview.current?.focus();
  }
  return <dialog ref={panel} className="photo-panel" aria-label="Console photography" data-clean={hidden}
    onKeyDown={(event) => event.stopPropagation()} onCancel={(event) => { event.preventDefault(); if (hidden) tools(true); else dismiss(); }}>
    <header hidden={hidden}><div><h2>Console photography</h2><p>Photograph your console and accessories with blank screens.</p></div>
      <button type="button" autoFocus onClick={dismiss}>Exit photography</button></header>
    <div className="photo-viewport">
      <canvas ref={preview} tabIndex={0} aria-label="Photo composition" aria-describedby="photo-movement"
        onKeyDown={(event) => {
          if (hidden && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); tools(true); }
          else if (studio.current?.key(event.key, event.shiftKey)) event.preventDefault();
        }}
        onPointerDown={(e) => { if (e.isPrimary) start.current = { x: e.clientX, y: e.clientY }; else start.current = null; }}
        onPointerCancel={() => { start.current = null; }}
        onPointerUp={(e) => {
          if (hidden && start.current && Math.hypot(e.clientX - start.current.x, e.clientY - start.current.y) < 5) tools(true);
          start.current = null;
        }} />
    </div>
    <footer hidden={hidden}>
      <div className="photo-options">
        <label>Lighting<select value={lighting} onChange={(e) => {
          const value = e.target.value as Lighting;
          setLighting(value); studio.current?.lighting(value);
        }}>{Object.keys(LIGHTS).map((light) => <option key={light}>{light}</option>)}</select></label>
        <label>Photo size<select value={size} onChange={(e) => {
          const index = Number(e.target.value);
          setSize(index); studio.current?.resize(SIZES[index]);
        }}>{SIZES.map(([w,h], i) => <option key={i} value={i}>{w} × {h}</option>)}</select></label>
        <button type="button" onClick={() => studio.current?.reset()}>Reset camera</button>
        <button type="button" onClick={() => tools(false)}>Hide controls</button>
      </div>
      <p id="photo-movement">Drag to orbit, right-drag to pan, scroll or pinch to zoom. On the photo, arrow keys orbit, Shift + arrows pan and + / − zoom. Tap the photo or press Escape to show hidden controls.</p>
      <div className="photo-actions">
        <button type="button" disabled={!ready || busy} onClick={() => void capture()}>{busy ? "Capturing…" : "Take photo"}</button>
        {file && <button type="button" onClick={() => save(file)}>Save PNG</button>}
        {file && shareAvailable(file) && <button type="button" onClick={() => void share(file)}>Share photo</button>}
        {message && <span role="status">{message}</span>}
      </div>
      {error && <p role="alert">{error}</p>}
    </footer>
  </dialog>;
}
