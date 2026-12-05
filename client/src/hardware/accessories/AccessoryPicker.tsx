import { useEffect, useId, useRef, useState } from "react";

export function AccessoryPicker() {
  const [open, setOpen] = useState(false);
  const [Panel, setPanel] = useState<typeof import("./AccessoryPanel").AccessoryPanel>();
  const [loadError, setLoadError] = useState(false);
  const panelId = useId();
  const root = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    let active = true;
    if (!Panel) {
      void import("./AccessoryPanel").then(({ AccessoryPanel }) => {
        if (active) setPanel(() => AccessoryPanel);
      }, () => {
        if (active) setLoadError(true);
      });
    }
    const onPointerDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      active = false;
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open, Panel]);

  return (
    <div ref={root} className="accessory-picker" onKeyDown={(e) => {
      e.stopPropagation();
      if (open && e.key === "Escape") {
        setOpen(false);
        toggle.current?.focus();
      }
    }}>
      <button type="button" ref={toggle} className={open ? "on" : ""} aria-expanded={open} aria-controls={open && Panel ? panelId : undefined}
        onClick={() => {
          setLoadError(false);
          setOpen((wasOpen) => !wasOpen);
        }}>
        Accessories
      </button>
      {Panel && <div className="shell-section" data-state={open ? "open" : "closed"} inert={!open}>
        <Panel panelId={panelId} />
      </div>}
      {open && loadError && <p role="alert">Couldn’t open Accessories. Reconnect and try again.</p>}
    </div>
  );
}
