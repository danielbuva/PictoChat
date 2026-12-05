import { useState, useSyncExternalStore } from "react";
import { readPublicGuest, subscribePublicGuest } from "./guestData";

export function PublicGuestDataEntry({ hidden = false }: { hidden?: boolean }) {
  const credential = useSyncExternalStore(subscribePublicGuest, readPublicGuest);
  const [Panel, setPanel] = useState<typeof import("./PublicGuestDataPanel").default>();
  const [error, setError] = useState(false);

  async function open() {
    try {
      const { default: View } = await import("./PublicGuestDataPanel");
      setError(false);
      setPanel(() => View);
    } catch {
      setError(true);
    }
  }

  return <>
    {!hidden && credential && <button type="button" aria-haspopup="dialog" onClick={() => void open()}>Public chat data</button>}
    {error && <span role="status">Public chat data controls could not load.</span>}
    {Panel && <Panel credential={credential} close={() => setPanel(undefined)} />}
  </>;
}
