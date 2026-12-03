import { useEffect, useRef, useState } from "react";
import type { DrawingCard, ScrapbookSelection } from "../apps/pictochat/PictoChatApp";
import { drawMessage } from "../apps/pictochat/ui";
import { SCRAPBOOK_LIMIT, ScrapbookFullError, addDrawing, listDrawings, removeDrawing, type SavedDrawing } from "../scrapbook/storage";
import "./scrapbook-panel.css";

async function renderPng({ from, bmp }: DrawingCard) {
  const canvas = document.createElement("canvas");
  canvas.width = bmp.w + 2;
  canvas.height = bmp.h + 2;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Drawing rendering is unavailable.");
  drawMessage(context, 0, 0, from, bmp);
  const png = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((png) => png ? resolve(png) : reject(new Error("Couldn’t render the PNG.")), "image/png");
  });
  return png.arrayBuffer();
}

function Drawing({ drawing, busy, onDelete }: { drawing: SavedDrawing; busy: boolean; onDelete(): void }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const url = URL.createObjectURL(new Blob([drawing.bytes], { type: "image/png" }));
    setUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [drawing.bytes]);
  return (
    <li>
      {url && <img src={url} alt={`Saved drawing ${drawing.id}`} loading="lazy" />}
      <div className="scrapbook-actions">
        {url && <a href={url} download={`pictochat-drawing-${drawing.id}.png`} aria-label={`Download drawing ${drawing.id} as PNG`}>Download PNG</a>}
        <button type="button" disabled={busy} onClick={onDelete} aria-label={`Delete drawing ${drawing.id}`}>Delete</button>
      </div>
    </li>
  );
}

export function ScrapbookPanel({ selection, onClose }: { selection: ScrapbookSelection; onClose(): void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [drawings, setDrawings] = useState<SavedDrawing[]>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error?: boolean }>();
  const [saved, setSaved] = useState<Partial<Record<keyof ScrapbookSelection, boolean>>>({});

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    let active = true;
    void listDrawings().then(
      (entries) => { if (active) setDrawings(entries); },
      () => { if (active) setMessage({ text: "Couldn’t read drawings on this device.", error: true }); },
    );
    return () => { active = false; };
  }, []);

  async function save(kind: keyof ScrapbookSelection, card: DrawingCard) {
    setBusy(true);
    try {
      const entry = await addDrawing(await renderPng(card));
      setDrawings((current) => [entry, ...(current ?? [])]);
      setSaved((current) => ({ ...current, [kind]: true }));
      setMessage({ text: "Drawing saved on this device." });
    } catch (error) {
      setMessage({ text: error instanceof ScrapbookFullError
        ? `Your scrapbook holds ${SCRAPBOOK_LIMIT} drawings. Delete one to make room.`
        : "Couldn’t save the drawing. Check your browser storage and try again.", error: true });
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: number) {
    if (!window.confirm("Delete this drawing from your scrapbook?")) return;
    setBusy(true);
    try {
      await removeDrawing(id);
      setDrawings((current) => current?.filter((drawing) => drawing.id !== id));
      setMessage({ text: "Drawing deleted." });
    } catch {
      setMessage({ text: "Couldn’t delete the drawing. Try again.", error: true });
    } finally {
      setBusy(false);
    }
  }

  const { draft, message: selected } = selection;
  const canSave = !!drawings && !busy;
  return (
    <dialog ref={dialog} className="scrapbook-panel" aria-labelledby="scrapbook-title" onClose={onClose}
      onCancel={(event) => { if (busy) event.preventDefault(); }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          if (!busy) dialog.current?.close();
        }
      }}>
      <header className="scrapbook-header">
        <h2 id="scrapbook-title">Scrapbook</h2>
        <button type="button" autoFocus disabled={busy} onClick={() => dialog.current?.close()}>Close</button>
      </header>
      <p className="scrapbook-note">Your saved drawings stay in this browser.</p>
      {(draft || selected) && (
        <div className="scrapbook-actions">
          {draft && <button type="button" aria-disabled={!canSave || saved.draft}
            onClick={() => { if (canSave && !saved.draft) void save("draft", draft); }}>Save draft</button>}
          {selected && <button type="button" aria-disabled={!canSave || saved.message}
            onClick={() => { if (canSave && !saved.message) void save("message", selected); }}>Save selected message</button>}
        </div>
      )}
      {message && <p className="scrapbook-note" role={message.error ? "alert" : "status"}>{message.text}</p>}
      {!drawings && !message && <p className="scrapbook-note" role="status">Loading drawings…</p>}
      {drawings?.length === 0 && <p className="scrapbook-note">No saved drawings yet.{!draft && !selected && " Draw a draft or select a message in PictoChat to save it here."}</p>}
      {!!drawings?.length && (
        <ul className="scrapbook-drawings" aria-label="Saved drawings">
          {drawings.map((drawing) => <Drawing key={drawing.id} drawing={drawing} busy={busy} onDelete={() => void remove(drawing.id)} />)}
        </ul>
      )}
    </dialog>
  );
}
