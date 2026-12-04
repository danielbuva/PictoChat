import { useEffect, useReducer, useRef, useState, useSyncExternalStore } from "react";
import { ROOM_NAMES } from "@dualscreen/shared";
import { currentNet } from "../apps/picturechat/session";
import { system } from "../os/System";
import { useRevealFocusedFlatPad } from "./useRevealFocusedFlatPad";

const subscribeToConsole = (listener: () => void) => system.subscribe(listener);
const loadPeoplePanel = () => import("./PeoplePanel");

/** Participant controls live outside the virtual console. */
export function People() {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  const [open, setOpen] = useState(false);
  const [Panel, setPanel] = useState<typeof import("./PeoplePanel").default>();
  const [failed, setFailed] = useState(false);
  const net = useSyncExternalStore(subscribeToConsole, currentNet);
  const trigger = useRef<HTMLButtonElement>(null);
  useRevealFocusedFlatPad(open, trigger, setOpen);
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
  async function toggle() {
    setOpen(!open);
    if (open || Panel) return;
    setFailed(false);
    try {
      const { default: View } = await loadPeoplePanel();
      setPanel(() => View);
    } catch {
      setFailed(true);
      setOpen(false);
    }
  }
  return <div className="people" onKeyDown={(event) => event.stopPropagation()}>
    <button ref={trigger} className="people-chip" onClick={() => void toggle()} aria-expanded={open} data-testid="people-chip">
      Room {ROOM_NAMES[net.room]} · {net.members.length}/16
    </button>
    {Panel && <Panel net={net} open={open} />}
    {failed && <p className="people-panel" role="status">People controls could not load. Try again.</p>}
  </div>;
}
