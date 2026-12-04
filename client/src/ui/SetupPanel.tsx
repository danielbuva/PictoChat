import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { NICKNAME_MAX, PROFILE_MESSAGE_MAX } from "@dualscreen/shared";
import { BOOT_NOTICE, BootApp } from "../os/apps/BootApp";
import { MONTHS, SettingsApp } from "../os/apps/SettingsApp";
import { daysInMonth } from "../os/time";
import type { App } from "../os/types";
import "./setup-panel.css";

const COLORS = ["Grey", "Brown", "Red", "Pink", "Orange", "Yellow", "Lime", "Green", "Dark green", "Sea green", "Turquoise", "Blue", "Navy", "Purple", "Violet", "Magenta"];
const ERRORS = {
  nickname: `Enter a nickname with 1 to ${NICKNAME_MAX} visible characters.`,
  message: `Use up to ${PROFILE_MESSAGE_MAX} visible characters for the personal message.`,
  wait: "Wait for the console to finish starting, then try again.",
};

function BootNotice({ app }: { app: BootApp }) {
  const pending = useRef<ReturnType<BootApp["requestContinue"]> | undefined>(undefined);
  const [continuing, setContinuing] = useState(false);
  useEffect(() => () => pending.current?.(), []);
  return <>
    <h3>{BOOT_NOTICE.heading}</h3>
    {BOOT_NOTICE.body.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
    <button type="button" disabled={continuing} onClick={() => {
      pending.current = app.requestContinue();
      setContinuing(true);
    }}>Continue</button>
    {continuing && <p role="status">Starting console…</p>}
  </>;
}

function ProfileForm({ app }: { app: SettingsApp }) {
  const [values, setValues] = useState(() => app.setupProfile());
  const [error, setError] = useState<keyof typeof ERRORS>();
  const [finishing, setFinishing] = useState(false);
  const nickname = useRef<HTMLInputElement>(null);
  const message = useRef<HTMLInputElement>(null);
  const days = daysInMonth(2000, values.birthMonth - 1);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const failure = app.completeSetup(values);
    setError(failure);
    if (failure === "nickname") nickname.current?.focus();
    else if (failure === "message") message.current?.focus();
    else if (!failure) setFinishing(true);
  }

  return <form onSubmit={submit} noValidate>
    <p id="setup-profile-help">People in your chat room can see your nickname (up to {NICKNAME_MAX} characters) and personal message (up to {PROFILE_MESSAGE_MAX} characters).</p>
    <label>
      Nickname (required)
      <input ref={nickname} value={values.nickname} required maxLength={NICKNAME_MAX * 8}
        aria-invalid={error === "nickname" || undefined}
        aria-describedby={error === "nickname" ? "setup-profile-help setup-error" : "setup-profile-help"}
        onChange={(e) => setValues({ ...values, nickname: e.currentTarget.value })} />
    </label>
    <label>
      Favorite color
      <select value={values.color} onChange={(e) => setValues({ ...values, color: Number(e.currentTarget.value) })}>
        {COLORS.map((color, index) => <option key={color} value={index}>{color}</option>)}
      </select>
    </label>
    <fieldset>
      <legend>Birthday</legend>
      <label>
        Month
        <select value={values.birthMonth} onChange={(e) => {
          const birthMonth = Number(e.currentTarget.value);
          setValues({ ...values, birthMonth, birthDay: Math.min(values.birthDay, daysInMonth(2000, birthMonth - 1)) });
        }}>
          {MONTHS.map((month, index) => <option key={month} value={index + 1}>{month}</option>)}
        </select>
      </label>
      <label>
        Day
        <select value={values.birthDay} onChange={(e) => setValues({ ...values, birthDay: Number(e.currentTarget.value) })}>
          {Array.from({ length: days }, (_, i) => <option key={i + 1}>{i + 1}</option>)}
        </select>
      </label>
    </fieldset>
    <label>
      Personal message (optional)
      <input ref={message} value={values.message} maxLength={PROFILE_MESSAGE_MAX * 8}
        aria-invalid={error === "message" || undefined}
        aria-describedby={error === "message" ? "setup-profile-help setup-error" : "setup-profile-help"}
        onChange={(e) => setValues({ ...values, message: e.currentTarget.value })} />
    </label>
    {error && <p id="setup-error" role="alert">{ERRORS[error]}</p>}
    <button type="submit" disabled={finishing}>Finish setup</button>
  </form>;
}

export default function SetupPanel({ app, onClose }: { app: App; onClose(): void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);

  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  useLayoutEffect(() => { title.current?.focus(); }, [app]);

  function close() {
    dialog.current?.close();
    onClose();
  }

  return <dialog ref={dialog} className="setup-panel" aria-labelledby="setup-heading" onKeyDown={(event) => event.stopPropagation()}
    onCancel={(event) => { event.preventDefault(); close(); }}>
    <header>
      <h2 id="setup-heading" ref={title} tabIndex={-1}>Console setup</h2>
      <button type="button" onClick={close}>Close</button>
    </header>
    {app instanceof BootApp && <BootNotice app={app} />}
    {app instanceof SettingsApp && <ProfileForm app={app} />}
  </dialog>;
}
