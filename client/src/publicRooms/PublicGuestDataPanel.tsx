import { useShellDialog, dismissDialog } from "../ui/panelMotion";
import { GuestDataControls } from "./GuestDataControls";
import { PublicAppealEntry } from "./PublicAppealEntry";
import "./public-room.css";

export default function PublicGuestDataPanel({ credential, close }: { credential?: string; close(): void }) {
  const dialog = useShellDialog();
  const dismiss = () => dismissDialog(dialog.current, close);
  return <dialog ref={dialog} className="public-room-panel" aria-labelledby="public-guest-data-heading"
    onCancel={(event) => { event.preventDefault(); dismiss(); }} onKeyDown={(event) => event.stopPropagation()}>
    <header>
      <h2 id="public-guest-data-heading">Public chat data</h2>
      <button type="button" onClick={dismiss}>Close</button>
    </header>
    <GuestDataControls credential={credential} />
    {import.meta.env.VITE_PUBLIC_ROOMS === "true" && credential && <PublicAppealEntry credential={credential} />}
  </dialog>;
}
