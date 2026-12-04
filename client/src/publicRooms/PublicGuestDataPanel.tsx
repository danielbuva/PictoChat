import { useEffect, useRef } from "react";
import { GuestDataControls } from "./GuestDataControls";
import { PublicAppealEntry } from "./PublicAppealEntry";
import "./public-room.css";

export default function PublicGuestDataPanel({ credential, close }: { credential?: string; close(): void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const panel = dialog.current;
    panel?.showModal();
    return () => { panel?.close(); };
  }, []);
  return <dialog ref={dialog} className="public-room-panel" aria-labelledby="public-guest-data-heading"
    onCancel={(event) => { event.preventDefault(); close(); }} onKeyDown={(event) => event.stopPropagation()}>
    <header>
      <h2 id="public-guest-data-heading">Public chat data</h2>
      <button type="button" onClick={close}>Close</button>
    </header>
    <GuestDataControls credential={credential} />
    {import.meta.env.VITE_PUBLIC_ROOMS === "true" && credential && <PublicAppealEntry credential={credential} />}
  </dialog>;
}
