import { useEffect, useRef, useState, type FormEvent } from "react";
import { sanitizeNickname } from "@pictochat/shared";
import { Drawing, DrawingPad } from "./DrawingPad";
import { GuestDataControls } from "./GuestDataControls";
import { reasons, usePublicRoom, type Discovery, type Preference, type PublicGuest, type Reason, type RoomId } from "./usePublicRoom";
import "./public-room.css";

type Report = { guest: PublicGuest; drawingId?: string };

export default function PublicRoomPanel({ discovery, close }: { discovery: Discovery; close(): void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [room, setRoom] = useState(discovery.rooms[0].id);
  const [nickname, setNickname] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [joinError, setJoinError] = useState("");
  const [report, setReport] = useState<Report>();
  const [reason, setReason] = useState<Reason | "">("");
  const session = usePublicRoom();
  const { view, pending } = session;
  const connected = view.status === "connected";
  const title = discovery.rooms.find(({ id }) => id === room)?.name;
  const busy = pending !== undefined;
  const preferred = new Map(view.preferences.map((setting) => [setting.targetGuestId, setting]));

  useEffect(() => {
    const panel = dialog.current;
    panel?.showModal();
    return () => { panel?.close(); };
  }, []);
  useEffect(() => {
    if (view.status === "idle") {
      setAccepted(false);
      setReport(undefined);
    }
  }, [view.status]);
  useEffect(() => { if (connected) heading.current?.focus(); }, [connected]);
  useEffect(() => {
    if (session.lastReportAck) setReport(undefined);
  }, [session.lastReportAck]);

  function dismiss() {
    session.leave();
    dialog.current?.close();
    close();
  }

  function join(event: FormEvent) {
    event.preventDefault();
    if (!accepted || view.status !== "idle") return;
    const clean = sanitizeNickname(nickname);
    if (!clean) {
      setJoinError("Choose a public nickname of 1 to 10 characters.");
      return;
    }
    setJoinError("");
    session.join(room, clean, discovery.rulesVersion);
  }

  function writePreference(guestId: string, field: "muted" | "blocked") {
    const previous = preferred.get(guestId) ?? { targetGuestId: guestId, muted: false, blocked: false };
    session.request({ ...previous, t: "preference", [field]: !previous[field] });
  }

  function askReport(selection: Report) {
    setReport(selection);
    setReason("");
  }

  function undo(setting: Preference) {
    session.request({ t: "preference", targetGuestId: setting.targetGuestId, muted: false, blocked: false });
  }

  const visible = view.drawings.filter(({ author }) => {
    const preference = preferred.get(author.guestId);
    return !preference?.muted && !preference?.blocked;
  });
  const remainingPreferences = view.preferences.filter(({ targetGuestId }) =>
    !view.members.some(({ guestId }) => guestId === targetGuestId));

  return <dialog ref={dialog} className="public-room-panel" aria-labelledby="public-room-heading"
    onCancel={(event) => { event.preventDefault(); dismiss(); }} onKeyDown={(event) => event.stopPropagation()}>
    <header>
      <h2 ref={heading} id="public-room-heading" tabIndex={-1}>{connected ? `Public ${title}` : "Public rooms"}</h2>
      <button type="button" onClick={dismiss}>{connected ? "Leave public room" : "Close"}</button>
    </header>

    {!connected && <form className="public-room-join" onSubmit={join}>
      <p>People you don’t know can join. Use a nickname and keep personal details out of drawings.</p>
      <p><a href="/legal/terms.html#public-rooms" target="_blank" rel="noopener noreferrer">Public room rules</a>{" · "}
        <a href="/legal/privacy.html#public-rooms" target="_blank" rel="noopener noreferrer">Public room privacy</a></p>
      <label>Public room
        <select value={room} disabled={view.status === "joining"} onChange={(event) => setRoom(event.currentTarget.value as RoomId)}>
          {discovery.rooms.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>
      <label>Public nickname
        <input value={nickname} maxLength={20} autoComplete="off" required disabled={view.status === "joining"}
          onChange={(event) => setNickname(event.currentTarget.value)} />
      </label>
      <label className="public-rules">
        <input type="checkbox" required checked={accepted} disabled={view.status === "joining"}
          onChange={(event) => setAccepted(event.currentTarget.checked)} />
        I accept the public room rules
      </label>
      <button type="submit" className="public-primary" disabled={!accepted || !nickname.trim() || view.status !== "idle"}>
        {view.status === "joining" ? "Joining…" : "Join public room"}
      </button>
    </form>}

    {(session.problem || joinError) && <p className="public-feedback" role="alert">{session.problem || joinError}</p>}
    {session.status && <p className="public-feedback" role="status">{session.status}</p>}
    <GuestDataControls credential={session.credential} disabled={busy || view.status === "joining"}
      disconnected={() => { session.finishDeletion(); setNickname(""); setAccepted(false); setJoinError(""); }} />
    {connected && <>
      {report && <form className="public-report" aria-labelledby="public-report-heading" onSubmit={(event) => {
        event.preventDefault();
        if (reason) session.request({ t: "report", targetGuestId: report.guest.guestId, drawingId: report.drawingId, reason });
      }}>
        <h3 id="public-report-heading">Report {report.guest.nickname}</h3>
        <p>{report.drawingId ? "The report sends a copy of this drawing for review." : "The report sends this guest’s nickname for review."}</p>
        <label>Reason
          <select required value={reason} onChange={(event) => setReason(event.currentTarget.value as Reason | "")} autoFocus>
            <option value="" disabled>Choose a reason</option>
            {reasons.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <div className="public-actions">
          <button type="submit" className="public-primary" disabled={!reason || busy}>{pending === "report" ? "Sending report…" : "Send report"}</button>
          <button type="button" disabled={pending === "report"} onClick={() => setReport(undefined)}>Cancel report</button>
        </div>
      </form>}
      <div className="public-layout">
        <div>
          <DrawingPad sent={session.lastDrawingAck} busy={busy} send={(drawing) => session.request({ t: "send", ...drawing })} />
          <section aria-labelledby="public-recent-heading">
            <h3 id="public-recent-heading">Recent drawings</h3>
            {visible.length === 0 && <p className="public-note">No visible drawings yet.</p>}
            <div className="public-transcript">
              {visible.map(({ drawingId, author, drawing }) => (
                <article key={drawingId} aria-label={`Drawing by ${author.nickname}`}>
                  <p>{author.nickname}</p>
                  <Drawing drawing={drawing} nickname={author.nickname} />
                  {author.guestId !== view.guest?.guestId && <button type="button" disabled={busy}
                    onClick={() => askReport({ guest: author, drawingId })}>Report drawing</button>}
                </article>
              ))}
            </div>
          </section>
        </div>
        <aside aria-labelledby="public-guest-heading">
          <h3 id="public-guest-heading">People <span aria-live="polite">({view.members.length})</span></h3>
          <ul className="public-roster">
            {view.members.map((guest) => {
              const setting = preferred.get(guest.guestId);
              const mine = guest.guestId === view.guest?.guestId;
              return <li key={guest.guestId}>
                <p>{guest.nickname}{mine ? " (you)" : ""}</p>
                {!mine && <div className="public-actions">
                  <button type="button" disabled={busy} onClick={() => writePreference(guest.guestId, "muted")}>{setting?.muted ? "Unmute" : "Mute"}</button>
                  <button type="button" disabled={busy} onClick={() => writePreference(guest.guestId, "blocked")}>{setting?.blocked ? "Unblock" : "Block"}</button>
                  <button type="button" disabled={busy} onClick={() => askReport({ guest })}>Report guest</button>
                </div>}
              </li>;
            })}
          </ul>
          <p className="public-note">Mute hides their drawings from you. Block hides drawings in both directions.</p>
          {remainingPreferences.length > 0 && <details>
            <summary>Safety preferences for absent guests</summary>
            <ul className="public-roster">
              {remainingPreferences.map((setting, index) => (
                <li key={setting.targetGuestId}>
                  <p>Guest {index + 1} · {setting.blocked ? "Blocked" : "Muted"}</p>
                  <button type="button" disabled={busy} onClick={() => undo(setting)}>Remove preference</button>
                </li>
              ))}
            </ul>
          </details>}
        </aside>
      </div>
    </>}
  </dialog>;
}
