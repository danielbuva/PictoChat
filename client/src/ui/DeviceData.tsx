import { useShellDialog, dismissDialog } from "./panelMotion";
import { useEffect, useRef, useState } from "react";
import { BACKUP_ACCEPT, BACKUP_EXTENSION, BackupError } from "../backup/binary";
import { FILE_PREFIX, PRODUCT_NAME } from "../brand";
import { createBackup, inspectBackup } from "../backup";
import { DeviceResetError, scheduleDeviceReset } from "../device/reset";
import { canEraseDeviceData } from "../device/session";
import { useLibrary } from "../library/useLibrary";
import { system } from "../os/System";
import "./device-data.css";
import { settleGameShutdowns } from "../apps/game/shutdowns";

function message(error: unknown, fallback: string) {
  return error instanceof BackupError ? error.message : fallback;
}

export default function DeviceData({ close }: { close(): void }) {
  const dialog = useShellDialog();
  const fileInput = useRef<HTMLInputElement>(null);
  const url = useRef<string | undefined>(undefined);
  const [download, setDownload] = useState<string>();
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof inspectBackup>>>();
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string>();
  const [confirm, setConfirm] = useState("");
  const [keptSaves, setKeptSaves] = useState<number>();
  const complete = keptSaves !== undefined;
  const locked = !!busy || complete;

  useEffect(() => {
    return () => { if (url.current) URL.revokeObjectURL(url.current); };
  }, []);

  async function prepareDownload() {
    setError(undefined);
    setBusy("Preparing backup…");
    setDownload(undefined);
    if (url.current) URL.revokeObjectURL(url.current);
    try {
      const app = system.activeApp as { flush?(): Promise<void> } | null;
      await app?.flush?.();
      // A powered-off game may still be committing its final save.
      await settleGameShutdowns();
      if (useLibrary.getState().saveError) throw new BackupError("The console couldn’t finish saving. Free up storage and try again.");
      url.current = URL.createObjectURL(await createBackup());
      setDownload(url.current);
    } catch (failure) {
      setError(message(failure, "Couldn’t prepare the backup. Check the browser’s local storage and try again."));
    } finally {
      setBusy(undefined);
    }
  }

  async function previewRestore(file: File | undefined) {
    if (!file) return;
    setPreview(undefined);
    setError(undefined);
    setBusy("Checking backup…");
    try {
      setPreview(await inspectBackup(file));
    } catch (failure) {
      setError(message(failure, `Couldn’t check the backup. Choose a valid ${PRODUCT_NAME} backup and try again.`));
    } finally {
      setBusy(undefined);
    }
  }

  async function restore() {
    if (!preview) return;
    if (system.activeAppId === "game") {
      setError("Save your game and close it before restoring your device data.");
      return;
    }
    setError(undefined);
    setBusy("Restoring backup…");
    try {
      setKeptSaves((await preview.restore()).keptSaves);
      setPreview(undefined);
    } catch (failure) {
      setError(message(failure, "Restore stopped. Check available storage, then retry with the same backup."));
      void useLibrary.getState().refresh();
    } finally {
      setBusy(undefined);
    }
  }

  async function erase() {
    if (confirm !== "DELETE") return;
    setError(undefined);
    setBusy("Preparing to erase…");
    try {
      // Cache the small recovery view before navigating away from this app.
      await import("./DeviceResetRecovery");
      await scheduleDeviceReset(async () => {
        const app = system.activeApp as { flush?(): Promise<void> } | null;
        await app?.flush?.();
      // A powered-off game may still be committing its final save.
      await settleGameShutdowns();
      });
    } catch (failure) {
      setError(failure instanceof DeviceResetError ? failure.message : "Couldn’t start the erase. Check browser storage and try again.");
      setBusy(undefined);
    }
  }

  return (
    <dialog ref={dialog} className="device-data" aria-labelledby="device-data-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!locked) dismissDialog(dialog.current, close);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        if (!locked) dismissDialog(dialog.current, close);
      }}>
      <header>
        <h2 id="device-data-title">Device data</h2>
        <button type="button" autoFocus disabled={locked} onClick={() => dismissDialog(dialog.current, close)}>Close</button>
      </header>
      <div className="device-data-content">
        {complete ? (
          <>
            <p id="device-data-restored" role="status">Backup restored. {keptSaves > 0 && `Kept existing saves for ${keptSaves} game${keptSaves === 1 ? "" : "s"}. `}
              Reload to use the restored settings.</p>
            <button type="button" autoFocus aria-describedby="device-data-restored" onClick={() => location.reload()}>
              Reload {PRODUCT_NAME}
            </button>
          </>
        ) : (
          <>
            <section aria-labelledby="backup-heading">
              <h3 id="backup-heading">Back up this device</h3>
              <p>Save your profile, settings, controls, saved consoles, scrapbook, and imported games with their saves in one file. Keep the file private.</p>
              <div className="device-data-actions">
                <button type="button" disabled={locked} onClick={() => void prepareDownload()}>Prepare backup</button>
                {download && <a href={download} download={`${FILE_PREFIX}-${new Date().toISOString().slice(0, 10)}${BACKUP_EXTENSION}`}>Download backup</a>}
              </div>
              <div role="status">{download && <p>Backup ready to download.</p>}</div>
            </section>
            <section aria-labelledby="restore-heading">
              <h3 id="restore-heading">Restore a backup</h3>
              <p>This replaces this device’s profile and settings. Existing cards, saved consoles, drawings, and game saves are kept.</p>
              <button type="button" disabled={locked} onClick={() => fileInput.current?.click()}>Choose backup…</button>
              <input type="file" hidden ref={fileInput} accept={BACKUP_ACCEPT} aria-label="Backup file"
                onChange={(event) => { void previewRestore(event.target.files?.[0]); event.target.value = ""; }} />
              <div className={preview ? "device-data-preview" : undefined}>
                <div role="status">{preview && <>
                  <p>Backup checked. {preview.counts.games} games · {preview.counts.cartridges} cards · {preview.counts.saves} with saves</p>
                  <p>{preview.counts.consoles} saved consoles · {preview.counts.drawings} scrapbook drawings</p>
                </>}</div>
                {preview && <button type="button" disabled={locked} onClick={() => void restore()}>Restore backup</button>}
              </div>
            </section>
            {canEraseDeviceData() && (
              <section aria-labelledby="erase-heading">
                <h3 id="erase-heading">Erase device data</h3>
                <p>Permanently remove this browser’s profile, settings, saved consoles, drawings, games, and saves. Use Public rooms to erase public room data.</p>
                <label>Type DELETE to confirm{" "}
                  <input value={confirm} disabled={locked} autoComplete="off" onChange={(event) => setConfirm(event.target.value)} />
                </label>
                <button type="button" disabled={locked || confirm !== "DELETE"} onClick={() => void erase()}>Erase device data</button>
              </section>
            )}
          </>
        )}
        {busy && <p role="status">{busy}</p>}
        {error && <p role="alert">{error}</p>}
      </div>
    </dialog>
  );
}
