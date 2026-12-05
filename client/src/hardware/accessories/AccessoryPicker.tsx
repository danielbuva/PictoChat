import { useState } from "react";
import { MenuBranch } from "../../ui/MenuSurface";

export function AccessoryPicker() {
  const [Panel, setPanel] = useState<typeof import("./AccessoryPanel").AccessoryPanel>();
  const [loadError, setLoadError] = useState(false);

  function load() {
    if (Panel) return;
    setLoadError(false);
    void import("./AccessoryPanel").then(
      ({ AccessoryPanel }) => setPanel(() => AccessoryPanel),
      () => setLoadError(true),
    );
  }

  return <MenuBranch route="accessories" button={{ children: "Accessories" }} onEnter={load}>
    {(open) => open && (Panel ? <Panel /> : loadError
      ? <p role="alert">Couldn’t open Accessories. <button onClick={load}>Retry</button></p>
      : <p role="status">Loading accessories…</p>)}
  </MenuBranch>;
}
