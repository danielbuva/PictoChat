import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { getLibrary } from "../library";
import { useLibrary } from "../library/useLibrary";

export interface InsertRequest {
  /** In 3D, play the physical insert animation; resolves through the shelf's onInsert. */
  insert(cartridgeId: string): boolean;
  eject(): boolean;
}

function fmtBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * The cartridge collection, outside the console. It is also the accessible
 * path: one tap inserts a card (the 3D view still animates it into the slot).
 */
export function Games({ physical }: { physical: React.RefObject<InsertRequest | null> }) {
  const lib = useLibrary();
  const [open, setOpen] = useState(false);
  const [showControls, setShowControls] = useState(false);
  const [ControlsPanel, setControlsPanel] = useState<typeof import("./Controls").default>();
  const [controlsError, setControlsError] = useState(false);
  const [dataOpen, setDataOpen] = useState(false);
  const [DataPanel, setDataPanel] = useState<typeof import("./DeviceData").default>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const saveRef = useRef<HTMLInputElement>(null);
  const saveTarget = useRef<string | null>(null);
  const gamesTrigger = useRef<HTMLButtonElement>(null);
  const dataTrigger = useRef<HTMLButtonElement>(null);
  const controlsTrigger = useRef<HTMLButtonElement>(null);
  const returningFromControls = useRef(false);

  useEffect(() => {
    if (!lib.loaded) void lib.refresh();
  }, [lib]);

  useLayoutEffect(() => {
    if (!showControls && returningFromControls.current) {
      returningFromControls.current = false;
      controlsTrigger.current?.focus();
    }
  }, [showControls]);

  const openControls = () => {
    setShowControls(true);
    if (ControlsPanel) return;
    setControlsError(false);
    void import("./Controls").then(
      ({ default: Panel }) => setControlsPanel(() => Panel),
      () => setControlsError(true),
    );
  };

  const openData = () => {
    setDataOpen(true);
    if (DataPanel) return;
    void import("./DeviceData").then(
      ({ default: Panel }) => setDataPanel(() => Panel),
      () => { setDataOpen(false); setNotice("Couldn’t load device data. Reconnect and reload to try again."); },
    );
  };

  const returnToCards = () => {
    returningFromControls.current = true;
    setShowControls(false);
  };

  const importFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    const { imported, failed } = await lib.importFiles(Array.from(files));
    setBusy(false);
    setNotice(failed.length ? `Imported ${imported}. Couldn't import: ${failed.join("; ")}` : `Imported ${imported} game${imported === 1 ? "" : "s"}.`);
  };

  // With the 3D shelf up, it owns the slot: it ejects any seated card (reporting the
  // eject) and seats the new one when its animation completes. Changing the slot here as
  // well would let the menu run a card the console isn't showing.
  const BUSY = "Wait for the card that's moving to settle.";
  const insert = (id: string) => {
    if (lib.insertedId === id) return;
    const shelf = physical.current;
    if (shelf) {
      if (!shelf.insert(id)) setNotice(BUSY);
      return;
    }
    if (lib.insertedId) void lib.unseat().then(() => lib.seat(id));
    else lib.seat(id);
  };

  const eject = () => {
    const shelf = physical.current;
    if (shelf) {
      if (!shelf.eject()) setNotice(BUSY);
      return;
    }
    void lib.unseat();
  };

  const exportSave = async (gameId: string, label: string) => {
    const blob = await getLibrary().exportSave(gameId);
    if (!blob) return setNotice("This game has no save yet.");
    download(blob, `${label.replace(/[^\w\- ]+/g, "").trim() || "save"}.sav`);
  };

  const importSave = async (file: File | undefined) => {
    const gameId = saveTarget.current;
    if (!file || !gameId) return;
    // A seated card's game keeps its save in memory and would write it back over the import.
    if (useLibrary.getState().insertedId === gameId) return setNotice("Take the card out before importing its save.");
    try {
      await getLibrary().importSave(gameId, file);
      setNotice("Save imported.");
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "Couldn't import that save.");
    }
  };

  const persist = async () => {
    const ok = await getLibrary().requestPersistence();
    setNotice(ok ? "Your library is now kept even when the browser needs space." : "The browser declined. Export your saves regularly as a backup.");
    void lib.refresh();
  };

  return (
    <div className="games" onKeyDown={(e) => {
      if (open || e.key === "Enter" || e.key === " ") e.stopPropagation();
      if (open && e.key === "Escape" && !e.defaultPrevented) {
        e.preventDefault();
        if (showControls) returnToCards();
        else {
          setOpen(false);
          gamesTrigger.current?.focus();
        }
      }
    }}>
      <button ref={gamesTrigger} className="games-chip" onClick={() => {
        setShowControls(false);
        setDataOpen(false);
        setOpen((o) => !o);
      }} aria-expanded={open} data-testid="games-chip">
        Games{lib.cartridges.length ? ` · ${lib.cartridges.length}` : ""}
        {lib.saveError && <span className="games-alert" aria-label="Save problem"> ⚠</span>}
      </button>
      {open && showControls && (ControlsPanel ? <ControlsPanel back={returnToCards} /> : (
        <div className="games-panel" role="dialog" aria-label="Controls">
          <button type="button" onClick={returnToCards}>Back to game cards</button>
          {controlsError ? <p role="alert">Couldn’t load controls. Reconnect and reload to try again.</p> : <p role="status">Loading controls…</p>}
        </div>
      ))}
      {open && !showControls && (
        <div className="games-panel" role="dialog" aria-label="Your game cards">
          <div className="games-head">
            <strong>Your game cards</strong>
            <button onClick={() => fileRef.current?.click()} disabled={busy} data-testid="games-import">
              {busy ? "Importing…" : "Import game…"}
            </button>
            <input ref={fileRef} type="file" accept=".nds,application/octet-stream" multiple hidden data-testid="games-file"
              onChange={(e) => { void importFiles(e.target.files); e.target.value = ""; }} />
            <input ref={saveRef} type="file" accept=".sav,.dsv,application/octet-stream" hidden data-testid="games-save-file"
              onChange={(e) => { void importSave(e.target.files?.[0]); e.target.value = ""; }} />
          </div>
          <p className="games-note">Games you import stay on this device. Nothing is uploaded.</p>
          <button type="button" ref={controlsTrigger} onClick={openControls}>Controls</button>{" "}
          <button type="button" ref={dataTrigger} onClick={openData} aria-haspopup="dialog" disabled={dataOpen && !DataPanel}>Device data</button>
          {dataOpen && !DataPanel && <p className="games-notice" role="status">Loading device data…</p>}
          {dataOpen && DataPanel && <DataPanel close={() => { setDataOpen(false); dataTrigger.current?.focus(); }} />}
          {lib.error && <p className="games-error">{lib.error}</p>}
          {lib.saveError && (
            <p className="games-error" role="alert" data-testid="games-save-error">
              Your game couldn't be saved: {lib.saveError} Keep the console on, free up space, then the game saves again on its own. Export the save as a backup.
            </p>
          )}
          {notice && <p className="games-notice" role="status">{notice}</p>}
          {lib.cartridges.length === 0 && lib.loaded && (
            <p className="games-empty">No cards yet. Import a Nintendo DS game file (.nds) you own to make a card.</p>
          )}
          <ul>
            {lib.cartridges.map((c) => {
              const inserted = lib.insertedId === c.id;
              return (
                <li key={c.id} data-testid="games-card" className={inserted ? "inserted" : ""}>
                  <span className="games-swatch" style={{ background: c.labelColor }} />
                  {editing === c.id ? (
                    <input className="games-label-input" defaultValue={c.label} autoFocus maxLength={40}
                      onBlur={(e) => { setEditing(null); void lib.rename(c.id, e.target.value); }}
                      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); e.stopPropagation(); }} />
                  ) : (
                    <button className="games-label" title="Rename" onClick={() => setEditing(c.id)}>{c.label}</button>
                  )}
                  {inserted ? (
                    <button onClick={eject} data-testid="games-eject">Eject</button>
                  ) : (
                    <button onClick={() => insert(c.id)} data-testid="games-insert">Insert</button>
                  )}
                  <details className="games-more">
                    <summary aria-label="More">⋯</summary>
                    <div>
                      <button onClick={() => void exportSave(c.gameId, c.label)}>Export save</button>
                      <button onClick={() => { saveTarget.current = c.gameId; saveRef.current?.click(); }}>Import save…</button>
                      <button onClick={() => { if (confirm(`Remove "${c.label}"? Its save stays on this device unless you remove every card for this game.`)) void lib.remove(c.id); }}>Remove card</button>
                    </div>
                  </details>
                </li>
              );
            })}
          </ul>
          {lib.usage && (
            <p className="games-usage">
              Using {fmtBytes(lib.usage.usedBytes)}{lib.usage.quotaBytes ? ` of ${fmtBytes(lib.usage.quotaBytes)}` : ""}.{" "}
              {lib.usage.persisted ? "Kept by the browser." : (
                <>The browser may clear this when it needs space. <button className="games-link" onClick={() => void persist()}>Keep my library</button></>
              )}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
