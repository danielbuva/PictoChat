import { useEffect, useReducer, useState } from "react";
import { FAVORITE_COLORS, ROOM_NAMES, type Member } from "@pictochat/shared";
import { currentNet } from "../apps/pictochat/session";
import { system } from "../os/System";

/**
 * Modern safety controls, deliberately kept OFF the console: a small chip that
 * opens the current room's participant list with Mute and Report. The original
 * software had neither, so they live in the page chrome, not the virtual screens.
 */
export function People() {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  const [open, setOpen] = useState(false);
  const [reported, setReported] = useState<Set<string>>(new Set());
  // The connection is created/destroyed by PictoChat (and power-off); re-check on OS changes.
  const [net, setNet] = useState(currentNet);
  useEffect(() => {
    const off = system.subscribe(() => setNet(currentNet()));
    return () => {
      off();
    };
  }, []);
  useEffect(() => {
    if (!net) return;
    const off = net.on(() => bump());
    return () => {
      off();
    };
  }, [net]);

  if (!net || net.room === null) return null;
  const others = net.members.filter((m) => m.id !== net.me?.id);

  const report = (m: Member) => {
    if (!confirm(`Report ${m.nickname} for abusive drawings or messages?\nThis logs the report for the operator; it doesn't notify them.`)) return;
    net.report(m.id);
    setReported((s) => new Set(s).add(m.id));
  };

  return (
    <div className="people">
      <button className="people-chip" onClick={() => setOpen((o) => !o)} aria-expanded={open} data-testid="people-chip">
        Room {ROOM_NAMES[net.room]} · {net.members.length}/16
      </button>
      {open && (
        <div className="people-panel" role="dialog" aria-label="People in this room">
          {others.length === 0 && <p className="people-empty">Nobody else is here yet. Send a friend the invite link.</p>}
          <ul>
            {others.map((m) => {
              const muted = net.isMuted(m.id);
              return (
                <li key={m.id}>
                  <span className="swatch" style={{ background: FAVORITE_COLORS[m.color] }} />
                  {/* Rendered as text by React: nicknames can never inject markup. */}
                  <span className="nick">{m.nickname}</span>
                  <button onClick={() => (muted ? net.unmute(m.id) : net.mute(m.id))}>{muted ? "Unmute" : "Mute"}</button>
                  <button onClick={() => report(m)} disabled={reported.has(m.id)}>
                    {reported.has(m.id) ? "Reported" : "Report"}
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="people-note">Muting hides their new messages on this device only.</p>
        </div>
      )}
    </div>
  );
}
