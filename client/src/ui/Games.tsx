import { useEffect, useRef, useState } from "react";
import { useLibrary } from "../library/useLibrary";
import { useRevealFocusedFlatPad } from "./useRevealFocusedFlatPad";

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

  useRevealFocusedFlatPad(open, trigger, setOpen);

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
