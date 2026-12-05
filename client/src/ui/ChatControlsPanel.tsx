import { useEffect, useLayoutEffect, useReducer, useRef, useState, type FormEvent } from "react";
import { DRAWING_DESCRIPTION_MAX, ROOM_CAPACITY, ROOM_NAMES, sanitizeDrawingDescription } from "@dualscreen/shared";
import type { PictureChatApp } from "../apps/picturechat/PictureChatApp";
import type { ChatNet } from "../apps/picturechat/net";
import "./chat-controls.css";

const TOOLS = [
  ["pen", "Pen"], ["eraser", "Eraser"], ["thick", "Thick"], ["thin", "Thin"],
  ["copy", "Copy visible drawing"], ["clear", "Clear drawing"],
] as const;

type SendResult = ReturnType<PictureChatApp["sendTextMessage"] | PictureChatApp["sendDescribedDrawing"]>;
const SEND_ERRORS: Partial<Record<SendResult, string>> = {
  full: "Shorten the message to fit on the drawing pad.",
  empty: "Add ink to the drawing pad before sending.",
  unavailable: "Rejoin the room to send your message.",
};

export default function ChatControlsPanel({ app, net, close }: {
  app: PictureChatApp; net: ChatNet; close(): void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const statusRegion = useRef<HTMLParagraphElement>(null);
  const sendButton = useRef<HTMLButtonElement>(null);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const [text, setText] = useState("");
  const [kind, setKind] = useState<"text" | "drawing">("text");
  const isText = kind === "text";
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const room = app.activeRoom;
  const { tool, size, rainbow } = app.drawingTool;
  const previousRoom = useRef(room);

  useLayoutEffect(() => {
    const panel = dialog.current!;
    panel.showModal();
    heading.current?.focus();
    return () => panel.close();
  }, []);
  useEffect(() => {
    const unsubscribe = net.on((event) => {
      if (event.t === "joined") setStatus(`Joined Room ${ROOM_NAMES[event.room]}.`);
      if (event.t === "full") setStatus(`Room ${ROOM_NAMES[event.room]} is full.`);
      if (event.t === "left") setStatus("Left the room.");
      redraw();
    });
    return () => { unsubscribe(); };
  }, [net]);
  useLayoutEffect(() => {
    if (previousRoom.current !== room) statusRegion.current?.focus();
    previousRoom.current = room;
  }, [room]);
  useLayoutEffect(() => {
    const button = sendButton.current;
    if (error && button === document.activeElement) button?.scrollIntoView({ block: "nearest" });
  }, [error]);

  function chooseRoom(index: number) {
    setStatus(app.joinRoom(index) ? `Joining Room ${ROOM_NAMES[index]}…` : `Room ${ROOM_NAMES[index]} is full.`);
  }
  function leave() {
    app.quit();
    setText("");
    setError("");
    setStatus("Left the room.");
    redraw();
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    setStatus("");
    const clean = sanitizeDrawingDescription(text);
    if (clean === null) return setError(`Enter up to ${DRAWING_DESCRIPTION_MAX} characters.`);
    if (isText && !clean) return setError("Enter a message to send.");
    const result = isText ? app.sendTextMessage(clean) : app.sendDescribedDrawing(clean);
    const message = SEND_ERRORS[result];
    if (message) return setError(message);
    setText("");
    setError("");
    setStatus(net.status === "online" ? "Message queued." : "Message queued for when the connection returns.");
  }

  return <dialog ref={dialog} className="chat-controls" aria-labelledby="chat-controls-title"
    onCancel={(event) => { event.preventDefault(); close(); }}
    onKeyDown={(event) => event.stopPropagation()}>
    <header>
      <h2 ref={heading} id="chat-controls-title" tabIndex={-1}>Chat controls</h2>
      <button type="button" onClick={close}>Close</button>
    </header>
    <p ref={statusRegion} role="status" tabIndex={-1}>
      {status || (room === null ? "Choose a private room." : `Room ${ROOM_NAMES[room]} · ${net.status}`)}
    </p>
    {room === null ? (
      <div className="chat-controls-actions">
        {ROOM_NAMES.map((name, index) =>
          <button type="button" key={name} onClick={() => chooseRoom(index)}>Join Room {name} ({net.counts[index] ?? 0}/{ROOM_CAPACITY})</button>)}
      </div>
    ) : <>
      <h3>Messages</h3>
      <div role="log" aria-label="Messages" tabIndex={0}>
        {[...app.recentMessages()].map(({ seq, from, description }) =>
          <p key={seq}><strong>{from.nickname}</strong> {description || "Drawing without a description"}</p>)}
      </div>
      <form onSubmit={submit}>
        <label>Send as <select value={kind} onChange={(event) => {
          setKind(event.target.value === "text" ? "text" : "drawing");
          setError("");
        }}>
          <option value="text">Text message</option>
          <option value="drawing">Current drawing</option>
        </select></label>
        <label>{isText ? "Message" : "Drawing description (optional)"}
          <textarea value={text} rows={2} aria-invalid={error ? true : undefined} aria-describedby="chat-text-hint"
            onChange={(event) => { setText(event.target.value); setError(""); }} />
        </label>
        <p id="chat-text-hint">Up to {DRAWING_DESCRIPTION_MAX} characters. {isText ? "Text also appears on the console." : "Describe the drawing for people who cannot see it."}</p>
        <p role="alert">{error}</p>
        <button ref={sendButton} type="submit">Send {isText ? "message" : "drawing"}</button>
      </form>
      <div className="chat-controls-actions" aria-label="Drawing tools" role="group">
        {TOOLS.map(([action, label]) => <button type="button" key={action}
          aria-pressed={action === "copy" || action === "clear" ? undefined : action === tool || action === size}
          onClick={() => {
            const performed = app.chatControls(action);
            setStatus(performed ? `${label} applied.` : "The visible drawing could not be copied.");
            redraw();
          }}>{action === "pen" && rainbow ? "Pen (rainbow ink)" : label}</button>)}
      </div>
      <button type="button" onClick={leave}>Leave room</button>
    </>}
  </dialog>;
}
