import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { PictureChatApp } from "../apps/picturechat/PictureChatApp";
import { currentNet } from "../apps/picturechat/session";
import { system } from "../os/System";

const subscribe = (fn: () => void) => system.subscribe(fn);
const appSnapshot = () => system.awake && system.activeAppId === "picturechat" ? system.activeApp as PictureChatApp : null;

export function ChatControls() {
  const app = useSyncExternalStore(subscribe, appSnapshot);
  const button = useRef<HTMLButtonElement>(null);
  const [openFor, setOpenFor] = useState<PictureChatApp>();
  const [Panel, setPanel] = useState<typeof import("./ChatControlsPanel").default>();
  const [error, setError] = useState(false);
  const net = currentNet();

  useEffect(() => {
    if (!app) setOpenFor(undefined);
  }, [app]);

  async function open() {
    setError(false);
    try {
      const { default: Controls } = await import("./ChatControlsPanel");
      if (appSnapshot() !== app || !app) return;
      setPanel(() => Controls);
      setOpenFor(app);
    } catch {
      setError(true);
    }
  }
  function close() {
    setOpenFor(undefined);
    requestAnimationFrame(() => button.current?.focus());
  }

  if (!app || !net) return null;
  return <>
    <button ref={button} type="button" aria-haspopup="dialog" onClick={() => void open()}
      onKeyDown={(event) => event.stopPropagation()}>Chat controls</button>
    {error && <span role="alert">Chat controls could not load. Try again.</span>}
    {Panel && openFor === app && <Panel app={app} net={net} close={close} />}
  </>;
}
