import { useEffect, useRef, useState } from "react";
import { useLibrary } from "../library/useLibrary";

export interface InsertRequest {
  /** In 3D, play the physical insert animation; resolves through the shelf's onInsert. */
  insert(cartridgeId: string): boolean;
  eject(): boolean;
}

export function Games({ physical }: { physical: React.RefObject<InsertRequest | null> }) {
  const lib = useLibrary();
  const [open, setOpen] = useState(false);
  const [Cards, setCards] = useState<typeof import("./GameCards").default>();
  const [failed, setFailed] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!lib.loaded) void lib.refresh();
  }, [lib]);

  useEffect(() => {
    if (!open) return;
    // Keep the shelf available alongside the console until it would cover a focused pad.
    const revealPad = ({ target }: FocusEvent) => {
      if (!(target instanceof HTMLElement) || !target.matches(".flat-controls .pad:focus-visible")) return;
      const cards = trigger.current?.parentElement?.querySelector('[role="dialog"]')?.getBoundingClientRect();
      const pad = target.getBoundingClientRect();
      if (cards && pad.left < cards.right && pad.right > cards.left && pad.top < cards.bottom && pad.bottom > cards.top) {
        setOpen(false);
      }
    };
    document.addEventListener("focusin", revealPad);
    return () => document.removeEventListener("focusin", revealPad);
  }, [open]);

  const toggle = () => {
    setOpen(!open);
    if (!open && !Cards) {
      setFailed(false);
      void import("./GameCards").then(({ default: Panel }) => setCards(() => Panel), () => setFailed(true));
    }
  };

  return (
    <div className="games" onKeyDown={(e) => {
      if (open || e.key === "Enter" || e.key === " ") e.stopPropagation();
      if (open && e.key === "Escape" && !e.defaultPrevented) {
        e.preventDefault();
        setOpen(false);
        trigger.current?.focus();
      }
    }}>
      <button ref={trigger} className="games-chip" onClick={toggle} aria-expanded={open} data-testid="games-chip">
        Games{lib.cartridges.length ? ` · ${lib.cartridges.length}` : ""}
        {lib.saveError && <span className="games-alert" aria-label="Save problem"> ⚠</span>}
      </button>
      {Cards ? <Cards physical={physical} open={open} /> : open && (
        <div className="games-panel" role="dialog" aria-label="Your game cards">
          {failed ? <p role="alert">Couldn’t load your game cards. Reconnect and reload.</p> : <p role="status">Loading game cards…</p>}
        </div>
      )}
    </div>
  );
}
