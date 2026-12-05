import { useEffect, useRef, useState } from "react";
import "./public-room-feature.css";
import { uuid } from "../util/uuid";

export default function PublicAppeal({ credential, disabled }: { credential: string; disabled?: boolean }) {
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<"sent" | "error">();
  const retry = useRef<{ message: string; requestId: string }>(null);
  const request = useRef<AbortController>(null);

  useEffect(() => () => request.current?.abort(), []);

  async function submit() {
    const clean = message.trim();
    if (!clean || clean.length > 500 || request.current || disabled) return;
    const body = retry.current?.message === clean ? retry.current : { message: clean, requestId: uuid() };
    retry.current = body;
    const controller = new AbortController();
    request.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 12_000);
    setSubmitting(true);
    setFeedback(undefined);
    try {
      const response = await fetch("/api/public-rooms/appeal", {
        method: "POST",
        headers: { Authorization: `Bearer ${credential}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
        cache: "no-store",
        redirect: "error",
        signal: controller.signal,
      });
      if (!response.ok) throw new Error("Appeal declined");
      retry.current = null;
      setMessage("");
      setFeedback("sent");
    } catch {
      setFeedback("error");
    } finally {
      window.clearTimeout(timeout);
      request.current = null;
      setSubmitting(false);
    }
  }

  return <form onSubmit={(event) => { event.preventDefault(); void submit(); }}>
    <label>Why should we review this decision?
      <textarea required maxLength={500} rows={3} value={message} disabled={submitting || disabled}
        onChange={(event) => setMessage(event.currentTarget.value)} />
    </label>
    <p className="public-note">The operator reviews appeals. Keep personal information out of your message.</p>
    <button type="submit" className="public-primary" disabled={submitting || disabled || !message.trim()}>
      {submitting ? "Sending appeal…" : "Send appeal"}
    </button>
    {feedback === "sent" && <p role="status">Appeal submitted.</p>}
    {feedback === "error" && <p role="alert">The appeal could not be confirmed. Try again.</p>}
  </form>;
}
