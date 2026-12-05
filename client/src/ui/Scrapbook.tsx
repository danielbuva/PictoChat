import { useEffect, useRef, useState } from "react";
import { PictureChatApp, type ScrapbookSelection } from "../apps/picturechat/PictureChatApp";
import { duration, motionMs } from "../motion/tokens";
import { system } from "../os/System";
import { useMenuOpen } from "./MenuSurface";

interface OpenScrapbook {
  Panel: typeof import("./ScrapbookPanel").ScrapbookPanel;
  selection: ScrapbookSelection;
}

export function Scrapbook() {
  const menuOpen = useMenuOpen();
  const trigger = useRef<HTMLButtonElement>(null);
  const [entry, setEntry] = useState<OpenScrapbook>();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => { if (!menuOpen) setOpen(false); }, [menuOpen, open]);
  useEffect(() => {
    if (!entry || open) return;
    const timeout = window.setTimeout(() => setEntry(undefined), motionMs(duration.quick, duration.instant));
    return () => window.clearTimeout(timeout);
  }, [entry, open]);

  const show = async () => {
    if (entry) {
      setOpen(true);
      return;
    }
    setLoading(true);
    setFailed(false);
    const app = system.activeApp;
    // Freeze the choices at the time the scrapbook opens, even if the chat
    // transcript advances while the dialog is in front of the console.
    const selection = system.awake && app instanceof PictureChatApp ? app.scrapbookSelection() : {};
    try {
      const { ScrapbookPanel: Panel } = await import("./ScrapbookPanel");
      setEntry({ Panel, selection });
      setOpen(true);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="scrapbook" onKeyDown={(event) => event.stopPropagation()}>
      <button ref={trigger} className="scrapbook-chip" type="button" disabled={loading} aria-expanded={open}
        onClick={() => open ? setOpen(false) : void show()}>{loading ? "Opening…" : "Scrapbook"}</button>
      {failed && <p className="scrapbook-load-error" role="alert">Couldn’t open the scrapbook. Reload and try again.</p>}
      {entry && <entry.Panel selection={entry.selection} open={open} onClose={() => { setOpen(false); trigger.current?.focus(); }} />}
    </div>
  );
}
