import { useState } from "react";
import { deletePublicGuest, forgetPublicGuest } from "./guestData";

export function GuestDataControls({ credential, disabled, disconnected }: {
  credential?: string;
  disabled?: boolean;
  disconnected?(): void;
}) {
  const [step, setStep] = useState<"idle" | "confirm" | "waiting" | "retry" | "forget">("idle");
  const [notice, setNotice] = useState("");
  const [problem, setProblem] = useState("");

  async function erase(held: string) {
    setStep("waiting");
    setProblem("");
    setNotice("");
    const result = await deletePublicGuest(held);
    if (result.outcome === "deleted" || result.outcome === "absent") {
      const message = result.outcome === "deleted"
        ? "Public guest data deleted. Limited safety records may remain."
        : "No public guest data remains for this credential. Limited safety records may remain.";
      setNotice(result.deviceCleared ? message : message + " Your browser could not clear the saved credential.");
      setStep("idle");
      disconnected?.();
    } else {
      setProblem("Server deletion could not be confirmed. Keep your public guest credential to try again.");
      setStep("retry");
    }
  }

  function forget(held: string) {
    if (forgetPublicGuest(held)) {
      setProblem("");
      setNotice("This device forgot the public guest. Server deletion was not confirmed.");
      setStep("idle");
      disconnected?.();
    } else {
      setProblem("This browser could not clear the public guest credential.");
    }
  }

  return <>
    {notice && <p className="public-feedback" role="status">{notice}</p>}
    {problem && <p className="public-feedback" role="alert">{problem}</p>}
    {credential && <section className="public-guest-data" aria-label="Public guest data">
      {step === "idle" && <button type="button" disabled={disabled} onClick={() => {
        setNotice("");
        setStep("confirm");
      }}>Delete public guest data</button>}
      {(step === "confirm" || step === "waiting") && <>
        <h3>Delete this public guest?</h3>
        <p>This ends your public session and removes your public nickname, recent messages, and mute and block settings. Ordinary case records can remain for up to 30 days from the start of a case. The operator may keep restricted evidence longer for a safety or legal report.</p>
        <div className="public-actions">
          <button type="button" className="public-primary" disabled={disabled || step === "waiting"} onClick={() => void erase(credential)}>
            {step === "waiting" ? "Deleting…" : "Confirm deletion"}
          </button>
          <button type="button" disabled={step === "waiting"} onClick={() => setStep("idle")}>Cancel deletion</button>
        </div>
      </>}
      {step === "retry" && <div className="public-actions">
        <button type="button" disabled={disabled} onClick={() => void erase(credential)}>Retry deletion</button>
        <button type="button" disabled={disabled} onClick={() => setStep("forget")}>Forget on this device</button>
      </div>}
      {step === "forget" && <>
        <h3>Forget this guest on this device?</h3>
        <p>You will lose the credential needed to retry deletion of this guest on the server.</p>
        <div className="public-actions">
          <button type="button" disabled={disabled} onClick={() => forget(credential)}>Confirm device-only reset</button>
          <button type="button" onClick={() => setStep("retry")}>Cancel device-only reset</button>
        </div>
      </>}
    </section>}
  </>;
}
