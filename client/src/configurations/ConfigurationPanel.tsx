import { useEffect, useRef, useState } from "react";
import { FILE_PREFIX } from "../brand";
import { useStore } from "../store/profile";
import { appearanceName, exportConfiguration, importConfiguration, snapshot } from "./format";
import { changeConsole, cleanName, collection, NAME_LIMIT, saveConsole, type Configuration } from "./storage";
import "./panel.css";

export function ConfigurationPanel({ close }: { close(): void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<Configuration[]>([]);
  const [selected, select] = useState("");
  const [label, setLabel] = useState("");
  const [rename, setRename] = useState<string>();
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(true);
  const [ready, setReady] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error?: boolean }>();
  const current = items.find(({ name }) => name === selected);

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    let active = true;
    void collection().then((saved) => {
      if (!active) return;
      setItems(saved);
      select(saved[0]?.name ?? "");
      setReady(true);
    }, () => { if (active) setNotice({ text: "Couldn’t open saved consoles. Check your browser storage and reopen this panel.", error: true }); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; element.close(); };
  }, []);

  async function action(run: () => Promise<void>) {
    setBusy(true);
    setNotice(undefined);
    try { await run(); }
    catch (error) {
      setNotice({ text: error instanceof Error ? error.message : "Couldn’t complete the change. Try again.", error: true });
    } finally { setBusy(false); }
  }

  function dismiss() {
    dialog.current?.close();
    close();
  }

  function update(saved: Configuration[], name: string, text: string) {
    setItems(saved); select(name); setRename(undefined); setDeleting(false); setNotice({ text });
  }
  function save() {
    void action(async () => {
      const saved = await saveConsole(label, snapshot(useStore.getState().hardware));
      const name = saved[saved.length - 1].name;
      update(saved, name, `Saved “${name}”.`); setLabel("");
    });
  }
  function importFile(file: File) {
    void action(async () => {
      const appearance = await importConfiguration(file);
      const saved = await saveConsole(appearanceName(appearance), appearance, true);
      const name = saved[saved.length - 1].name;
      update(saved, name, `Imported “${name}”. Select Load to apply it.`);
    });
  }
  function download(item: Configuration) {
    void action(async () => {
      const url = URL.createObjectURL(new Blob([exportConfiguration(item.appearance)], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url; link.download = `${FILE_PREFIX}-console-${item.appearance.model}.json`;
      document.body.append(link);
      try { link.click(); } finally { link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
      setNotice({ text: "Configuration exported." });
    });
  }

  return <dialog ref={dialog} className="console-config-panel" aria-labelledby="console-config-title"
    onCancel={(event) => { event.preventDefault(); if (!ready || !busy) dismiss(); }} onKeyDown={(event) => event.stopPropagation()}>
    <header><h2 id="console-config-title">Saved consoles</h2>
      <button type="button" autoFocus disabled={busy && ready} onClick={dismiss}>Close</button></header>
    <p>Keep a console’s model, shell colour, charms, strap and stickers in this browser.</p>
    <fieldset disabled={!ready || busy}>
      <form onSubmit={(event) => { event.preventDefault(); save(); }}>
        <label>Configuration name<input maxLength={NAME_LIMIT} value={label} onChange={(event) => setLabel(event.target.value)} /></label>
        <button type="submit" disabled={!label.trim()}>Save current console</button>
      </form>
      <button type="button" onClick={() => input.current?.click()}>Import JSON</button>
      <input hidden ref={input} type="file" accept=".json,application/json" onChange={(event) => {
        const file = event.target.files?.[0]; event.target.value = ""; if (file) importFile(file);
      }} />
      {items.length > 0 && <section aria-label="Saved configurations">
        <label>Saved configuration<select value={selected} onChange={(event) => {
          select(event.target.value); setRename(undefined); setDeleting(false); setNotice(undefined);
        }}>{items.map(({ name }) => <option key={name}>{name}</option>)}</select></label>
        {current && <>
          <p>{appearanceName(current.appearance)}</p>
          <div className="console-config-actions">
            <button type="button" onClick={() => {
              useStore.getState().setHardware({ stickerPlacement: {}, ...current.appearance });
              setNotice({ text: `Loaded “${current.name}”.` });
            }}>Load</button>
            <button type="button" onClick={() => download(current)}>Export JSON</button>
            <button type="button" onClick={() => { setRename(current.name); setDeleting(false); }}>Rename</button>
            <button type="button" onClick={() => { setDeleting(true); setRename(undefined); }}>Delete</button>
          </div>
        </>}
        {rename !== undefined && <form onSubmit={(event) => {
          event.preventDefault();
          void action(async () => {
            const name = cleanName(rename);
            update(await changeConsole(selected, name), name, `Renamed to “${name}”.`);
          });
        }}><label>New name<input autoFocus maxLength={NAME_LIMIT} value={rename} onChange={(event) => setRename(event.target.value)} /></label>
          <button type="submit" disabled={!rename.trim()}>Save name</button>
          <button type="button" onClick={() => setRename(undefined)}>Cancel</button></form>}
        {deleting && <div><p>Delete “{selected}” from saved consoles?</p>
          <button type="button" onClick={() => void action(async () => {
            const saved = await changeConsole(selected);
            update(saved, saved[0]?.name ?? "", "Saved console deleted.");
          })}>Confirm delete</button>{" "}
          <button type="button" onClick={() => setDeleting(false)}>Cancel</button></div>}
      </section>}
    </fieldset>
    {notice && <p role={notice.error ? "alert" : "status"}>{notice.text}</p>}
  </dialog>;
}
