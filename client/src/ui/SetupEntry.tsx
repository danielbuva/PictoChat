import { useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { system } from "../os/System";

const subscribe = (listener: () => void) => system.subscribe(listener);
function setupApp() {
  const app = system.activeApp;
  return system.awake && !system.shuttingDownNow && (app?.id === "boot" || app?.id === "setup") ? app : null;
}

export function SetupEntry({ fallback }: { fallback: RefObject<HTMLButtonElement | null> }) {
  const app = useSyncExternalStore(subscribe, setupApp);
  const [Panel, setPanel] = useState<typeof import("./SetupPanel").default>();
  const [failed, setFailed] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    if (app || !Panel) return;
    setPanel(undefined);
    fallback.current?.focus();
  }, [app, Panel, fallback]);

  async function open() {
    setFailed(false);
    try {
      const { default: SetupPanel } = await import("./SetupPanel");
      if (setupApp()) setPanel(() => SetupPanel);
    } catch {
      setFailed(true);
    }
  }

  if (!app) return null;
  return <>
    <button type="button" ref={trigger} aria-haspopup="dialog" onClick={() => void open()}>Console setup</button>
    {failed && <span role="alert">Console setup could not load. Reconnect and try again.</span>}
    {Panel && <Panel app={app} onClose={() => {
      setPanel(undefined);
      trigger.current?.focus();
    }} />}
  </>;
}
