import { useEffect, useReducer, useState, useSyncExternalStore } from "react";
import { ROOM_NAMES } from "@dualscreen/shared";
import { currentNet } from "../apps/picturechat/session";
import { system } from "../os/System";
import { MenuBranch } from "./MenuSurface";

const subscribeToConsole = (listener: () => void) => system.subscribe(listener);
const loadPeoplePanel = () => import("./PeoplePanel");

/** Participant controls live outside the virtual console. */
export function People() {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  const [Panel, setPanel] = useState<typeof import("./PeoplePanel").default>();
  const [failed, setFailed] = useState(false);
  const net = useSyncExternalStore(subscribeToConsole, currentNet);
  useEffect(() => {
    if (!net) return;
    // The join event follows the confirmed roster. Warm the module without opening the panel.
    const warm = () => { void loadPeoplePanel().catch(() => {}); };
    const off = net.on((event) => {
      if (event.t === "joined") warm();
      bump();
    });
    if (net.room !== null && net.status === "online") warm();
    bump();
    return () => { off(); };
  }, [net]);

  if (!net || net.room === null) return null;
  async function load() {
    if (Panel) return;
    setFailed(false);
    try {
      const { default: View } = await loadPeoplePanel();
      setPanel(() => View);
    } catch {
      setFailed(true);
    }
  }
  return <MenuBranch route="people" className="people" onEnter={() => void load()} button={{
    className: "people-chip", "data-testid": "people-chip",
    children: `Room ${ROOM_NAMES[net.room]} · ${net.members.length}/16`,
  }}>
    {(open) => Panel ? <Panel net={net} open={open} /> : open && (failed
      ? <p role="alert">People controls could not load. <button onClick={() => void load()}>Retry</button></p>
      : <p role="status">Loading room roster…</p>)}
  </MenuBranch>;
}
