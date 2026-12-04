import { useEffect, useRef, useState, type FocusEvent, type FormEvent } from "react";
import { ROOM_NAMES } from "@dualscreen/shared";
import type { NetStatus } from "../apps/picturechat/net";
import { closeNet, currentNet, inviteUrl, parseInvitationCode, setSessionCode, type Invitation } from "../apps/picturechat/session";
import { system } from "../os/System";
import "./invite-panel.css";

type InviteQr = typeof import("./InviteQr").default;

function selectVisibleText({ currentTarget }: FocusEvent<HTMLInputElement>) {
  currentTarget.select();
  currentTarget.scrollIntoView({ block: "nearest" });
}

interface Props {
  code: string;
  incoming: (Invitation & { room: number }) | null;
  onSession(code: string): void;
  onClose(): void;
  openLid(): void;
}

export default function InvitePanel({ code, incoming, onSession, onClose, openLid }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const linkField = useRef<HTMLInputElement>(null);
  const cancelPending = useRef<(() => void) | null>(null);
  const [room, setRoom] = useState(() => currentNet()?.room ?? 0);
  const [joinCode, setJoinCode] = useState("");
  const [showQr, setShowQr] = useState(false);
  const [Qr, setQr] = useState<InviteQr>();
  const [qrError, setQrError] = useState(false);
  const [waiting, setWaiting] = useState<string | null>(null);
  const [problem, setProblem] = useState("");
  const [sharing, setSharing] = useState("");
  const url = inviteUrl(code, room);
  const roomCode = `${code}:${ROOM_NAMES[room]}`;

  useEffect(() => {
    const panel = dialog.current;
    panel?.showModal();
    return () => { cancelPending.current?.(); };
  }, []);

  function dismiss() {
    cancelPending.current?.();
    dialog.current?.close();
    onClose();
  }

  function join(invitation: Invitation) {
    if (cancelPending.current) return;
    if (system.shuttingDownNow) {
      setProblem("Wait for the console to power off, then try again.");
      return;
    }
    setProblem("");
    const previous = currentNet();
    if (previous && previous.session !== invitation.code) closeNet();
    setSessionCode(invitation.code);
    onSession(invitation.code);
    openLid();
    if (system.power === "off") system.powerOn("picturechat");
    else if (system.activeAppId !== "picturechat" || currentNet() !== previous) system.launch("picturechat");
    const net = currentNet();
    if (!net) {
      setProblem("PictureChat could not start. Try again.");
      return;
    }
    const target = invitation.room;
    if (target === null || net.room === target) {
      if (target === null) net.leave();
      dismiss();
      return;
    }

    const previousRoom = net.room;
    const name = ROOM_NAMES[target];
    function status(state: NetStatus) {
      setWaiting(!navigator.onLine || state === "offline"
        ? `Offline. Waiting to join Room ${name}…` : `Joining Room ${name}…`);
    }
    function stop() {
      offNet();
      offConsole();
      cancelPending.current = null;
    }
    const offNet = net.on((event) => {
      if (event.t === "joined" && event.room === target) {
        stop();
        dismiss();
      } else if (event.t === "full" && event.room === target) {
        stop();
        setWaiting(null);
        setProblem(`Room ${name} is full.`);
      } else if (event.t === "status") status(event.status);
    });
    const offConsole = system.subscribe(() => {
      if (currentNet() === net && system.activeAppId === "picturechat") return;
      stop();
      setWaiting(null);
    });
    cancelPending.current = () => {
      stop();
      if (currentNet() !== net) return;
      if (previousRoom === null) net.leave();
      else net.join(previousRoom);
    };
    status(net.status);
    net.join(target);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const invitation = parseInvitationCode(joinCode);
    if (invitation) join(invitation);
    else setProblem("Enter a room code like ABC234:B, or a private session code.");
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setSharing("Link copied.");
    } catch {
      linkField.current?.focus();
      linkField.current?.select();
      setSharing("Copy the selected link.");
    }
  }

  async function share() {
    try { await navigator.share({ title: "Join my PictureChat room", url }); }
    catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setSharing("Sharing is unavailable. Copy the link instead.");
    }
  }

  async function toggleQr() {
    setShowQr(!showQr);
    if (showQr || Qr) return;
    setQrError(false);
    try {
      const { default: Code } = await import("./InviteQr");
      setQr(() => Code);
    } catch {
      setQrError(true);
    }
  }
  return (
    <dialog ref={dialog} className="invite-panel" aria-labelledby="invite-heading"
      onKeyDown={(event) => event.stopPropagation()}
      onCancel={(event) => { event.preventDefault(); dismiss(); }}>
      <header>
        <h2 id="invite-heading">{incoming ? "PictureChat invitation" : "Private room invitations"}</h2>
        <button type="button" autoFocus onClick={dismiss}>{waiting || incoming ? "Cancel" : "Close"}</button>
      </header>
      {waiting ? <p role="status">{waiting}</p> : incoming ? (
        <>
          <p>Private session <strong>{incoming.code}</strong></p>
          <button type="button" className="invite-primary" onClick={() => join(incoming)}>Join Room {ROOM_NAMES[incoming.room]}</button>
        </>
      ) : (
        <>
          <label>Room to share
            <select value={room} onChange={(event) => { setRoom(Number(event.target.value)); setSharing(""); }}>
              {ROOM_NAMES.map((name, index) => <option key={name} value={index}>Room {name}</option>)}
            </select>
          </label>
          <label>Room code<input readOnly value={roomCode} onFocus={selectVisibleText} /></label>
          <label>Invitation link<input ref={linkField} readOnly value={url} onFocus={selectVisibleText} /></label>
          <div className="invite-actions">
            <button type="button" onClick={() => void copy()}>Copy link</button>
            {typeof navigator.share === "function" && <button type="button" onClick={() => void share()}>Share link</button>}
            <button type="button" aria-expanded={showQr} onClick={() => void toggleQr()}>{showQr ? "Hide QR code" : "Show QR code"}</button>
            <button type="button" onClick={() => join({ code, room })}>Join Room {ROOM_NAMES[room]} on this console</button>
          </div>
          {sharing && <p role="status">{sharing}</p>}
          {showQr && (Qr ? <Qr url={url} /> : qrError
            ? <p role="alert">The QR code is unavailable. Copy the link instead.</p>
            : <p role="status">Generating QR code…</p>)}
          <form className="invite-join" onSubmit={submit}>
            <label>Enter a room code
              <input type="text" name="room-code" value={joinCode} onChange={(event) => setJoinCode(event.target.value)}
                placeholder="ABC234:B" autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={64} required />
            </label>
            <button type="submit" className="invite-primary">Join</button>
          </form>
        </>
      )}
      {problem && <p role="alert">{problem}</p>}
    </dialog>
  );
}
