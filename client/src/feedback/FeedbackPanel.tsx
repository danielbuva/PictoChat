import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import {
  FEEDBACK_CATEGORIES, FEEDBACK_LABELS, FEEDBACK_MAX_DESCRIPTION, FEEDBACK_MIN_DESCRIPTION, FEEDBACK_MIN_LETTERS, FEEDBACK_WAIT_MS,
  isFeedbackResult, normalizeFeedbackDescription, type FeedbackCategory, type FeedbackDiagnostics, type FeedbackResult,
} from "@pictochat/shared";
import { collectDiagnostics } from "./diagnostics";
import "./feedback.css";

const githubFeedback = import.meta.env.VITE_GITHUB_FEEDBACK === "true";
const DESCRIPTION_HINT = `Write at least ${FEEDBACK_MIN_DESCRIPTION} characters, including ${FEEDBACK_MIN_LETTERS} letters.`;
const LOCAL_MESSAGES = {
  copied: "Report copied.",
  manual: "Copy the selected report.",
  download: "Report download started.",
};
const MESSAGES: Record<FeedbackResult, string> = {
  submitted: "Your report was sent to GitHub.",
  duplicate: "An identical report was already sent.",
  unconfirmed: "Delivery could not be confirmed. Retrying the same report is safe.",
  unavailable: "Feedback is unavailable here.",
  rate_limited: "Feedback limit reached. Please try again later.",
  invalid: `${DESCRIPTION_HINT} Leave out links and private details.`,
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
  const descriptionField = useRef<HTMLTextAreaElement>(null);
  const descriptionError = useRef<HTMLSpanElement>(null);
  const reportField = useRef<HTMLTextAreaElement>(null);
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
  const [localResult, setLocalResult] = useState<{ text: string; status: keyof typeof LOCAL_MESSAGES }>();
  const finished = result === "submitted" || result === "duplicate";
  const invalidDescription = result === "invalid";
  const descriptionTooShort = description.trim().length < FEEDBACK_MIN_DESCRIPTION;
  const clean = normalizeFeedbackDescription(description);
  const report = clean && [
    "PictoChat feedback",
    FEEDBACK_LABELS[category],
    clean,
    ...(diagnostics ? ["Diagnostics\n" + JSON.stringify(diagnostics, null, 2)] : []),
  ].join("\n\n") + "\n";
  const local = report === localResult?.text ? localResult : undefined;
  const manual = local?.status === "manual" ? local : undefined;

  function revealDescription() {
    descriptionField.current?.focus();
    descriptionError.current?.scrollIntoView({ block: "nearest" });
  }

  function rejectDescription() {
    if (invalidDescription) revealDescription();
    else setResult("invalid");
  }

  useLayoutEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();
    return () => dialog.close();
  }, []);

  useLayoutEffect(() => {
    if (invalidDescription && !sending) revealDescription();
  }, [invalidDescription, sending]);

  useLayoutEffect(() => {
    if (manual) {
      const field = reportField.current;
      field?.focus();
      field?.select();
      field?.scrollIntoView({ block: "nearest" });
    }
  }, [manual]);

  useEffect(() => {
    if (!githubFeedback) return;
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

  async function exportReport(download: boolean) {
    if (!report) {
      rejectDescription();
      return;
    }
    setResult(undefined);
    try {
      if (download) {
        const url = URL.createObjectURL(new Blob([report], { type: "text/plain;charset=utf-8" }));
        const link = document.createElement("a");
        link.href = url;
        link.download = "pictochat-feedback.txt";
        document.body.append(link);
        try { link.click(); }
        finally { link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
      } else {
        await navigator.clipboard.writeText(report);
      }
      setLocalResult({ text: report, status: download ? "download" : "copied" });
    } catch {
      setLocalResult({ text: report, status: "manual" });
    }
  }

  async function send() {
    if (!challenge || !acknowledged || sending || finished) return;
    if (!clean || website) {
      rejectDescription();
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
        <form onSubmit={(event) => {
          event.preventDefault();
          if (githubFeedback) void send();
        }}>
          <p id="feedback-privacy">Copy or download a text report to share yourself. Leave out personal details, room codes, messages and game information.</p>
          <label htmlFor="feedback-category">Category</label>
          <select id="feedback-category" value={category} disabled={sending}
            onChange={(event) => setCategory(event.target.value as FeedbackCategory)}>
            {FEEDBACK_CATEGORIES.map((value) => <option key={value} value={value}>{FEEDBACK_LABELS[value]}</option>)}
          </select>
          <label htmlFor="feedback-description">Description</label>
          {invalidDescription ? <span id="feedback-description-error" ref={descriptionError} role="alert">{MESSAGES.invalid}</span>
            : <span id="feedback-description-hint">{DESCRIPTION_HINT}</span>}
          <textarea id="feedback-description" ref={descriptionField} aria-describedby={invalidDescription
            ? "feedback-description-error feedback-privacy" : "feedback-description-hint feedback-privacy"}
            aria-invalid={invalidDescription || undefined} value={description} minLength={FEEDBACK_MIN_DESCRIPTION}
            maxLength={FEEDBACK_MAX_DESCRIPTION} required disabled={sending} onChange={(event) => {
              setDescription(event.target.value);
              if (invalidDescription) setResult(undefined);
            }} />
          {githubFeedback && <input aria-hidden="true" className="feedback-website" name="website" autoComplete="off" tabIndex={-1}
            value={website} onChange={(event) => setWebsite(event.target.value)} />}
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
          <div className="feedback-actions">
            <button type="button" disabled={sending || descriptionTooShort} onClick={() => void exportReport(false)}>
              Copy report
            </button>
            <button type="button" disabled={sending || descriptionTooShort} onClick={() => void exportReport(true)}>
              Download report
            </button>
          </div>
          {local && <p role="status">{LOCAL_MESSAGES[local.status]}</p>}
          {manual && <>
            <label htmlFor="feedback-copy">Report text</label>
            <textarea id="feedback-copy" ref={reportField} value={manual.text} readOnly spellCheck={false} />
          </>}
          {githubFeedback && <>
            <p>Reports sent to GitHub are published on its public issue tracker.</p>
            <label className="feedback-check"><input type="checkbox" checked={acknowledged} required disabled={sending}
              onChange={(event) => setAcknowledged(event.target.checked)} /> I understand this report will be public.</label>
            {availability === "checking" && <p role="status">Checking availability…</p>}
            {availability === "unavailable" && <div className="feedback-unavailable">
              <p role="status">{MESSAGES.unavailable}</p>
              <button type="button" onClick={() => setRefresh((value) => value + 1)}>Try again</button>
            </div>}
            <button type="submit" disabled={sending || !challenge || !acknowledged || descriptionTooShort}>
              {sending ? "Sending…" : "Send feedback"}
            </button>
          </>}
          {result && !invalidDescription && <p role="status">{MESSAGES[result]}</p>}
        </form>}
    </dialog>
  );
}
