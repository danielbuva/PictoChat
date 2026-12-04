import { useEffect, useRef, useState } from "react";

type Turnstile = {
  render(container: HTMLElement, options: {
    sitekey: string;
    action: string;
    size: "flexible";
    "response-field": false;
    "refresh-expired": "auto";
    "refresh-timeout": "manual";
    callback(token: string): void;
    "expired-callback"(): void;
    "error-callback"(): boolean;
    "timeout-callback"(): void;
  }): string;
  remove(widgetId: string): void;
};

const scriptUrl = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
let loading: Promise<Turnstile> | undefined;

function loadTurnstile() {
  const host = window as Window & { turnstile?: Turnstile };
  if (host.turnstile) return Promise.resolve(host.turnstile);
  if (loading) return loading;
  loading = new Promise<Turnstile>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = scriptUrl;
    script.async = true;
    const fail = () => {
      window.clearTimeout(timeout);
      script.remove();
      reject(new Error("Turnstile unavailable"));
    };
    const timeout = window.setTimeout(fail, 12_000);
    script.addEventListener("load", () => {
      if (!host.turnstile) { fail(); return; }
      window.clearTimeout(timeout);
      resolve(host.turnstile);
    }, { once: true });
    script.addEventListener("error", fail, { once: true });
    document.head.append(script);
  }).catch((error: unknown) => {
    loading = undefined;
    throw error;
  });
  return loading;
}

export default function TurnstileCheck({ siteKey, onToken }: { siteKey: string; onToken(token: string): void }) {
  const mount = useRef<HTMLDivElement>(null);
  const [attempt, setAttempt] = useState(0);
  const [feedback, setFeedback] = useState<"loading" | "ready" | "expired" | "error">("loading");

  useEffect(() => {
    let active = true;
    let remove: (() => void) | undefined;
    function fail() {
      if (!active) return;
      onToken("");
      setFeedback("error");
    }

    void loadTurnstile().then((api) => {
      if (!active || !mount.current) return;
      setFeedback("ready");
      const id = api.render(mount.current, {
        sitekey: siteKey,
        action: "public_join",
        size: "flexible",
        "response-field": false,
        "refresh-expired": "auto",
        "refresh-timeout": "manual",
        callback: (token) => {
          if (!active) return;
          setFeedback("ready");
          onToken(token);
        },
        "expired-callback": () => {
          if (!active) return;
          onToken("");
          setFeedback("expired");
        },
        "error-callback": () => { fail(); return true; },
        "timeout-callback": fail,
      });
      remove = () => api.remove(id);
    }).catch(fail);
    return () => {
      active = false;
      remove?.();
    };
  }, [attempt, onToken, siteKey]);

  return <div className="public-challenge">
    <div ref={mount} />
    {feedback === "loading" && <p role="status">Loading security check…</p>}
    {feedback === "expired" && <p role="status">Refreshing the expired security check…</p>}
    {feedback === "error" && <>
      <p role="alert">The security check could not finish.</p>
      <button type="button" onClick={() => { setFeedback("loading"); setAttempt(attempt + 1); }}>Retry security check</button>
    </>}
  </div>;
}
