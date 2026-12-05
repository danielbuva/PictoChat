import { useRef, useState } from "react";

export function Feedback() {
  const trigger = useRef<HTMLButtonElement>(null);
  const [Panel, setPanel] = useState<typeof import("./FeedbackPanel").default>();
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  async function open() {
    setLoading(true);
    setFailed(false);
    try {
      const { default: Component } = await import("./FeedbackPanel");
      setPanel(() => Component);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }

  return <>
    <button ref={trigger} className="feedback-link" type="button" disabled={loading} aria-haspopup="dialog"
      onKeyDown={(event) => event.stopPropagation()} onClick={() => void open()}>Feedback</button>
    {failed && <span className="feedback-load-error" role="alert">Couldn’t open feedback. Try again.</span>}
    {Panel && <Panel close={() => { setPanel(undefined); requestAnimationFrame(() => trigger.current?.focus()); }} />}
  </>;
}
