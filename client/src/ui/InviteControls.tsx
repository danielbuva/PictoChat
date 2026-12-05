import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { createPortal } from "react-dom";
import { ROOM_NAMES } from "@dualscreen/shared";
import { currentNet, currentSessionCode, readRoomInvitation, setSessionCode } from "../apps/picturechat/session";
import { system } from "../os/System";

type InvitePanel = typeof import("./InvitePanel").default;
const subscribeToConsole = (listener: () => void) => system.subscribe(listener);

export function InviteControls({ openLid, menuButton }: { openLid(): void; menuButton: RefObject<HTMLButtonElement | null> }) {
  // Read a complete invitation before assigning a new private session to a bare URL.
  const [incoming, setIncoming] = useState(readRoomInvitation);
  const [code, setCode] = useState(currentSessionCode);
  const [Panel, setPanel] = useState<InvitePanel>();
  const [open, setOpen] = useState(incoming !== null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const net = useSyncExternalStore(subscribeToConsole, currentNet);
  const subscribeToRoom = useCallback((listener: () => void) => net?.on(listener) ?? (() => {}), [net]);
  const soloRoom = useSyncExternalStore(subscribeToRoom, () =>
    net?.status === "online" && net.room !== null && net.members.length === 1 && net.members[0].id === net.me?.id
      ? ROOM_NAMES[net.room] : null);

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
    requestAnimationFrame(() => (menuButton.current?.getAttribute("aria-expanded") === "true" ? trigger : menuButton).current?.focus());
  }

  return (
    <>
      <div className="session" data-solo={soloRoom !== null || undefined}>
        <span className="session-code" title="Private session — only people with the link or code can join">
          <span aria-hidden="true">🔒</span> <span className="session-label">Private session </span>
          <b data-testid="session-code">{code}</b>
        </span>
        <button ref={trigger} type="button" aria-haspopup="dialog" disabled={loading} onClick={() => {
          setOpen(true);
          if (!Panel) void loadPanel();
        }}>{loading ? "Opening…" : soloRoom ? `Invite to Room ${soloRoom}` : "Invite a friend"}</button>
        {failed && <span role="alert">Invitations unavailable. Try again.</span>}
      </div>
      {open && Panel && createPortal(<Panel code={code} incoming={incoming} onSession={setCode} onClose={close} openLid={openLid} />, document.body)}
    </>
  );
}
