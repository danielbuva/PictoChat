import { useEffect, useReducer, useState } from "react";
import { FAVORITE_COLORS, type Member } from "@pictochat/shared";
import type { ChatNet } from "../apps/pictochat/net";

export default function PeoplePanel({ net, open }: { net: ChatNet; open: boolean }) {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  const [reported, setReported] = useState<Set<string>>(new Set());
  // Report errors carry no request ID, so keep one outstanding report at a time.
  const [pending, setPending] = useState<string | null>(null);
  useEffect(() => {
    setPending(null);
    const off = net.on((event) => {
      if (event.t === "reported") {
        setReported((s) => new Set(s).add(event.member));
        setPending((id) => id === event.member ? null : id);
      } else if ((event.t === "status" && event.status === "offline") ||
        (event.t === "error" && event.id === undefined && (event.code === "rate_limited" || event.code === "bad_request"))) {
        setPending(null);
      }
      bump();
    });
    // Read any room or roster update that arrived before the listener was installed.
    bump();
    return () => { off(); };
  }, [net]);

  if (!open || net.room === null) return null;
  const others = net.members.filter((m) => m.id !== net.me?.id);

  const report = (m: Member) => {
    if (pending !== null) return;
    if (!confirm(`Report ${m.nickname} for abusive drawings or messages?\nThis logs the report for the operator; it doesn't notify them.`)) return;
    if (net.report(m.id)) setPending(m.id);
  };

  return (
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
              <button onClick={() => report(m)} disabled={reported.has(m.id) || pending !== null}>
                {reported.has(m.id) ? "Reported" : pending === m.id ? "Reporting…" : "Report"}
              </button>
            </li>
          );
        })}
      </ul>
      <p className="people-note">Muting hides their new messages on this device only.</p>
    </div>
  );
}
