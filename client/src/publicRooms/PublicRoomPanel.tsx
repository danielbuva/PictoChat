import { lazy, Suspense, useEffect, useRef, useState, type FormEvent } from "react";
import { publicNicknameAllowed, sanitizeNickname } from "@dualscreen/shared";
import { Drawing, DrawingPad } from "./DrawingPad";
import { GuestDataControls } from "./GuestDataControls";
import { PublicAppealEntry } from "./PublicAppealEntry";
import { reasons, usePublicRoom, type Discovery, type Preference, type PublicGuest, type Reason, type RoomId } from "./usePublicRoom";
import "./public-room.css";
import "./public-room-feature.css";

type Report = { guest: PublicGuest; drawingId?: string };
const PublicTextPad = lazy(() => import("./PublicTextPad").catch(() => ({
  default: () => <p role="alert">The keyboard could not load. Reload the page to try again.</p>,
})));
const TurnstileCheck = lazy(() => import("./TurnstileCheck").catch(() => ({
  default: () => <p role="alert">The security check could not load. Reload the page to try again.</p>,
})));

export default function PublicRoomPanel({ discovery, close }: { discovery: Discovery; close(): void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [room, setRoom] = useState(discovery.rooms[0].id);
  const [nickname, setNickname] = useState("");
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [compose, setCompose] = useState<"drawing" | "text">("drawing");
  const [openedText, setOpenedText] = useState(false);
  const [joinError, setJoinError] = useState("");
  const [report, setReport] = useState<Report>();
  const [reason, setReason] = useState<Reason | "">("");
  const [now, setNow] = useState(Date.now);
  const session = usePublicRoom();
  const { view, pending, reportedGuests } = session;
  const connected = view.status === "connected";
  const idle = view.status === "idle";
  const title = discovery.rooms.find(({ id }) => id === room)?.name;
  const busy = pending !== undefined;
  const joining = view.status === "joining";
  const consented = ageConfirmed && accepted;
  const waitSeconds = Math.max(0, Math.ceil(((view.postAfter ?? 0) - now) / 1000));
  const postingPaused = waitSeconds > 0;
  const typing = compose === "text";
  const preferred = new Map(view.preferences.map((setting) => [setting.targetGuestId, setting]));

  useEffect(() => {
    const panel = dialog.current;
    panel?.showModal();
    return () => { panel?.close(); };
  }, []);
  useEffect(() => {
    if (idle) {
      setReport(undefined);
      setCompose("drawing");
      setOpenedText(false);
    }
  }, [idle]);
  useEffect(() => { if (connected) heading.current?.focus(); }, [connected]);
  useEffect(() => {
    if (session.lastReportAck) setReport(undefined);
  }, [session.lastReportAck]);
  useEffect(() => {
    if (!view.postAfter || view.postAfter <= Date.now()) return;
    function tick() {
      const time = Date.now();
      setNow(time);
      if (time >= view.postAfter!) window.clearInterval(timer);
    }
    const timer = window.setInterval(tick, 1000);
    tick();
    return () => window.clearInterval(timer);
  }, [view.postAfter]);

  function dismiss() {
    session.leave();
    dialog.current?.close();
    close();
  }

  function join(event: FormEvent) {
    event.preventDefault();
    if (!consented || !turnstileToken || !idle) return;
    const clean = sanitizeNickname(nickname);
    if (!clean) {
      setJoinError("Choose a public nickname of 1 to 10 characters.");
      return;
    }
    if (!publicNicknameAllowed(clean)) {
      setJoinError("Choose a nickname without links, slurs or staff titles.");
      return;
    }
    setJoinError("");
    session.join(room, clean, discovery.rulesVersion, turnstileToken);
    setTurnstileToken("");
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
    return !reportedGuests.has(author.guestId) && !preference?.muted && !preference?.blocked;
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
      <p>Public rooms are for ages 13 and older. You may chat with people you don’t know.</p>
      <ul>
        <li>Use a nickname and keep personal details private.</li>
        <li>Keep messages and drawings safe. No slurs, harassment, threats or links.</li>
        <li>Report unsafe behaviour. A report immediately hides that guest from you.</li>
      </ul>
      <p><a href="/legal/terms.html#public-rooms" target="_blank" rel="noopener noreferrer">Public room rules</a>{" · "}
        <a href="/legal/privacy.html#public-rooms" target="_blank" rel="noopener noreferrer">Public room privacy</a></p>
      <label>Public room
        <select value={room} disabled={joining} onChange={(event) => setRoom(event.currentTarget.value as RoomId)}>
          {discovery.rooms.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>
      <label>Public nickname
        <input value={nickname} maxLength={20} autoComplete="off" required disabled={joining}
          onChange={(event) => { setNickname(event.currentTarget.value); setJoinError(""); }} />
      </label>
      <label className="public-rules">
        <input type="checkbox" required checked={ageConfirmed} disabled={joining}
          onChange={(event) => { setAgeConfirmed(event.currentTarget.checked); setTurnstileToken(""); }} />
        I am 13 or older
      </label>
      <label className="public-rules">
        <input type="checkbox" required checked={accepted} disabled={joining}
          onChange={(event) => { setAccepted(event.currentTarget.checked); setTurnstileToken(""); }} />
        I accept the public room rules
      </label>
      {consented && !joining && <Suspense fallback={<p role="status">Loading security check…</p>}>
        <TurnstileCheck siteKey={discovery.siteKey} onToken={setTurnstileToken} />
      </Suspense>}
      <button type="submit" className="public-primary" disabled={!consented || !turnstileToken || !nickname.trim() || joining}>
        {joining ? "Joining…" : "Join public room"}
      </button>
    </form>}

    {(joinError || session.problem) && <p className="public-feedback" role="alert">{joinError || session.problem}</p>}
    {session.status && <p className="public-feedback" role="status">{session.status}</p>}
    <GuestDataControls credential={session.credential} disabled={busy || joining}
      disconnected={() => {
        session.finishDeletion();
        setNickname("");
        setAgeConfirmed(false);
        setAccepted(false);
        setTurnstileToken("");
        setJoinError("");
      }} />
    {session.credential && <PublicAppealEntry credential={session.credential} disabled={busy || joining} />}
    {connected && <>
      {report && <form className="public-report" aria-labelledby="public-report-heading" onSubmit={(event) => {
        event.preventDefault();
        if (reason) session.request({
          t: "report", targetGuestId: report.guest.guestId,
          drawingId: reason === "inappropriate_name" ? undefined : report.drawingId, reason,
        });
      }}>
        <h3 id="public-report-heading">{reportedGuests.has(report.guest.guestId) ? "Report guest" : `Report ${report.guest.nickname}`}</h3>
        <p>{report.drawingId && reason !== "inappropriate_name"
          ? "The report includes a copy of this message."
          : "The report includes this guest’s nickname."}</p>
        <p><a href="/legal/copyright.html" target="_blank" rel="noopener noreferrer">Copyright takedown and counter-notices</a></p>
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
          {postingPaused && <p className="public-note">New guests can post in {waitSeconds} seconds.</p>}
          <div className="public-actions public-compose-options" role="group" aria-label="Message type">
            <button type="button" aria-pressed={!typing} onClick={() => setCompose("drawing")}>Draw</button>
            <button type="button" aria-pressed={typing} onClick={() => { setOpenedText(true); setCompose("text"); }}>Type</button>
          </div>
          <div hidden={typing}>
            <DrawingPad sent={session.lastDrawingAck} busy={busy} postingPaused={postingPaused}
              send={(drawing) => session.request({ t: "send", ...drawing })} />
          </div>
          {openedText && <div hidden={!typing}>
            <Suspense fallback={<p role="status">Loading keyboard…</p>}>
              <PublicTextPad sent={session.lastTextAck} busy={busy} postingPaused={postingPaused}
                send={(text) => session.request({ t: "text", text })} />
            </Suspense>
          </div>}
          <section aria-labelledby="public-recent-heading">
            <h3 id="public-recent-heading">Recent messages</h3>
            {visible.length === 0 && <p className="public-note">No visible messages yet.</p>}
            <div className="public-transcript">
              {visible.map(({ drawingId, author, drawing }) => (
                <article key={drawingId} aria-label={`${drawing.text ? "Message" : "Drawing"} by ${author.nickname}`}>
                  <p>{author.nickname}</p>
                  {drawing.text
                    ? <p className="public-text">{drawing.text}</p>
                    : <Drawing drawing={drawing} nickname={author.nickname} />}
                  {author.guestId !== view.guest?.guestId && <button type="button" disabled={busy}
                    onClick={() => askReport({ guest: author, drawingId })}>{drawing.text ? "Report message" : "Report drawing"}</button>}
                </article>
              ))}
            </div>
          </section>
        </div>
        <aside aria-labelledby="public-guest-heading">
          <h3 id="public-guest-heading">People <span aria-live="polite">({view.members.length})</span></h3>
          <ul className="public-roster">
            {view.members.filter(({ guestId }) => !reportedGuests.has(guestId)).map((guest) => {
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
          <p className="public-note">Mute hides their messages from you. Block hides messages in both directions.</p>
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
