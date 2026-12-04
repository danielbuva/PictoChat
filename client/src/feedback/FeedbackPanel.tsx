import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import {
  FEEDBACK_CATEGORIES, FEEDBACK_LABELS, FEEDBACK_MAX_DESCRIPTION, FEEDBACK_WAIT_MS,
  isFeedbackResult, normalizeFeedbackDescription, type FeedbackCategory, type FeedbackDiagnostics, type FeedbackResult,
} from "@pictochat/shared";
import { collectDiagnostics } from "./diagnostics";
import "./feedback.css";

const MESSAGES: Record<FeedbackResult, string> = {
  submitted: "Your report was sent to GitHub.",
  duplicate: "An identical report was already sent.",
  unconfirmed: "Delivery could not be confirmed. Retrying the same report is safe.",
  unavailable: "Feedback is unavailable here.",
  rate_limited: "Feedback limit reached. Please try again later.",
  invalid: "Use plain text and leave out links, personal details, room codes, logs and game information.",
  expired: "The form expired. Review your report and send it again.",
};

function request(path: string, options: RequestInit = {}) {
  return fetch(path, {
    method: "POST", credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer", redirect: "error", ...options,
  });
}

function scrollDiagnosticsPage(event: KeyboardEvent<HTMLPreElement>) {
  const down = event.key === "PageDown";
  if ((!down && event.key !== "PageUp") || event.defaultPrevented ||
    event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;

  const preview = event.currentTarget;
  const { scrollTop, scrollHeight, clientHeight } = preview;
  if (down ? scrollTop >= scrollHeight - clientHeight : scrollTop <= 0) return;
  preview.scrollTop = scrollTop + (down ? clientHeight : -clientHeight);
  if (preview.scrollTop !== scrollTop) event.preventDefault();
}

export default function FeedbackPanel({ close }: { close(): void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [category, setCategory] = useState<FeedbackCategory>("bug");
  const [description, setDescription] = useState("");
  const [acknowledged, setAcknowledged] = useState(false);
  const [diagnostics, setDiagnostics] = useState<FeedbackDiagnostics>();
  const [diagnosticsUnavailable, setDiagnosticsUnavailable] = useState(false);
  const [website, setWebsite] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [availability, setAvailability] = useState("checking");
  const [challenge, setChallenge] = useState<string>();
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<FeedbackResult>();
  const finished = result === "submitted" || result === "duplicate";

  useLayoutEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();
    return () => dialog.close();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let wait: ReturnType<typeof setTimeout> | undefined;
    const deadline = setTimeout(() => controller.abort(), 5000);
    let disposed = false;
    setAvailability("checking");
    setChallenge(undefined);
    void (async () => {
      try {
        const response = await request("/api/feedback/prepare", { signal: controller.signal });
        const status: { available?: boolean; challenge?: string } = await response.json();
        if (disposed) return;
        if (!response.ok || status.available !== true || typeof status.challenge !== "string") {
          setAvailability("unavailable");
          return;
        }
        const prepared = status.challenge;
        setAvailability("ready");
        wait = setTimeout(() => setChallenge(prepared), FEEDBACK_WAIT_MS);
      } catch {
        if (!disposed) setAvailability("unavailable");
      } finally {
        clearTimeout(deadline);
      }
    })();
    return () => {
      disposed = true;
      clearTimeout(wait);
      clearTimeout(deadline);
      controller.abort();
    };
  }, [refresh]);

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!challenge || !acknowledged || sending || finished) return;
    const clean = normalizeFeedbackDescription(description);
    if (!clean || website) {
      setResult("invalid");
      return;
    }
    const controller = new AbortController();
    const deadline = setTimeout(() => controller.abort(), 15_000);
    setSending(true);
    setResult(undefined);
    try {
      const response = await request("/api/feedback", {
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          challenge, website: "", report: { category, description: clean, acknowledgePublic: true, ...(diagnostics && { diagnostics }) },
        }),
        signal: controller.signal,
      });
      const body: { status?: unknown } = await response.json();
      const status = isFeedbackResult(body.status) ? body.status : "unconfirmed";
      setResult(status);
      if (status === "expired") setRefresh((value) => value + 1);
    } catch {
      setResult("unconfirmed");
    } finally {
      clearTimeout(deadline);
      setSending(false);
    }
  }

  return (
    <dialog ref={ref} className="feedback-dialog" aria-labelledby="feedback-title" onKeyDown={(event) => event.stopPropagation()}
      onCancel={(event) => { event.preventDefault(); if (!sending) close(); }}>
      <header><h2 id="feedback-title">Feedback</h2><button type="button" disabled={sending} onClick={close}>Close</button></header>
      {finished ? <p role="status">{MESSAGES[result]}</p> :
        <form onSubmit={(event) => void send(event)}>
          <p id="feedback-public">Reports are published on the public GitHub issue tracker. Leave out personal details, room codes, messages and game information.</p>
          <label htmlFor="feedback-category">Category</label>
          <select id="feedback-category" value={category} disabled={sending}
            onChange={(event) => setCategory(event.target.value as FeedbackCategory)}>
            {FEEDBACK_CATEGORIES.map((value) => <option key={value} value={value}>{FEEDBACK_LABELS[value]}</option>)}
          </select>
          <label htmlFor="feedback-description">Description</label>
          <textarea id="feedback-description" aria-describedby="feedback-public" value={description} minLength={20}
            maxLength={FEEDBACK_MAX_DESCRIPTION} required disabled={sending}
            onChange={(event) => setDescription(event.target.value)} />
          <input aria-hidden="true" className="feedback-website" name="website" autoComplete="off" tabIndex={-1}
            value={website} onChange={(event) => setWebsite(event.target.value)} />
          <label className="feedback-check"><input type="checkbox" checked={!!diagnostics} disabled={sending}
            onChange={(event) => {
              const snapshot = event.target.checked ? collectDiagnostics() : undefined;
              setDiagnostics(snapshot);
              setDiagnosticsUnavailable(event.target.checked && !snapshot);
            }} /> Include diagnostics</label>
          {diagnosticsUnavailable && <p role="status">Diagnostics are unavailable for this configuration.</p>}
          {diagnostics && <section>
            <h3 id="feedback-preview-title">Diagnostic preview</h3>
            <pre role="region" aria-labelledby="feedback-preview-title" tabIndex={0}
              data-testid="feedback-preview" onKeyDown={scrollDiagnosticsPage}>{JSON.stringify(diagnostics, null, 2)}</pre>
          </section>}
          <label className="feedback-check"><input type="checkbox" checked={acknowledged} required disabled={sending}
            onChange={(event) => setAcknowledged(event.target.checked)} /> I understand this report will be public.</label>
          {availability === "checking" && <p role="status">Checking availability…</p>}
          {availability === "unavailable" && <div className="feedback-unavailable">
            <p role="status">{MESSAGES.unavailable}</p>
            <button type="button" onClick={() => setRefresh((value) => value + 1)}>Try again</button>
          </div>}
          <div className="feedback-actions">
            <button type="submit" disabled={sending || !challenge || !acknowledged || description.trim().length < 20}>
              {sending ? "Sending…" : "Send feedback"}
            </button>
            {result && <p role="status">{MESSAGES[result]}</p>}
          </div>
        </form>}
    </dialog>
  );
}
