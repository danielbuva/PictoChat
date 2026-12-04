import { useCallback, useEffect, useRef, useState } from "react";
import { currentSessionCode, readRoomInvitation, setSessionCode } from "../apps/pictochat/session";

type InvitePanel = typeof import("./InvitePanel").default;

export function InviteControls({ openLid }: { openLid(): void }) {
  // Read a complete invitation before assigning a new private session to a bare URL.
  const [incoming, setIncoming] = useState(readRoomInvitation);
  const [code, setCode] = useState(currentSessionCode);
  const [Panel, setPanel] = useState<InvitePanel>();
  const [open, setOpen] = useState(incoming !== null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);

  const loadPanel = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    try {
      const { default: Loaded } = await import("./InvitePanel");
      setPanel(() => Loaded);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { if (incoming) void loadPanel(); }, [incoming, loadPanel]);

  function close() {
    if (incoming) setSessionCode(code);
    setIncoming(null);
    setOpen(false);
    requestAnimationFrame(() => trigger.current?.focus());
  }

  return (
    <>
      <div className="session" data-constrained={import.meta.env.VITE_PUBLIC_ROOMS === "true" || code.length > 8 || undefined}>
        <span title="Private session — only people with the link or code can join">
          🔒 <span className="session-label">Private session </span><b data-testid="session-code">{code}</b>
        </span>
        <button ref={trigger} type="button" aria-haspopup="dialog" disabled={loading} onClick={() => {
          setOpen(true);
          if (!Panel) void loadPanel();
        }}>{loading ? "Opening…" : "Invite a friend"}</button>
        {failed && <span role="alert">Invitations unavailable. Try again.</span>}
      </div>
      {open && Panel && <Panel code={code} incoming={incoming} onSession={setCode} onClose={close} openLid={openLid} />}
    </>
  );
}
