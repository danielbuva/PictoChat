import { useEffect, useReducer, useState } from "react";
import { FAVORITE_COLORS, PRIVATE_PREFERENCE_LIMIT, type Member } from "@dualscreen/shared";
import type { ChatNet } from "../apps/picturechat/net";

export default function PeoplePanel({ net, open }: { net: ChatNet; open: boolean }) {
  const [, bump] = useReducer((n: number) => n + 1, 0);
  const [reported, setReported] = useState<Set<string>>(new Set());
  // Report errors carry no request ID, so keep one outstanding report at a time.
  const [pending, setPending] = useState<string | null>(null);
  const [warning, setWarning] = useState<string>();
  useEffect(() => {
    setPending(null);
    setWarning(undefined);
    const off = net.on((event) => {
      if (event.t === "reported") {
        setReported((s) => new Set(s).add(event.member));
        setPending((id) => id === event.member ? null : id);
      } else if (event.t === "private_safety") {
        setWarning(event.warning);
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

  if (net.room === null) return null;
  const others = net.members.filter((m) => m.id !== net.me?.id);
  const safety = net.privateSafety;
  const preferences = safety?.entries() ?? [];
  const saved = preferences.filter(({ peer }) => !others.some((m) => m.peer === peer));
  const blockLimit = preferences.filter(({ blocked }) => blocked).length >= PRIVATE_PREFERENCE_LIMIT;
  const canBlock = safety?.supported && net.status === "online";
  const mute = (peer: string, nickname?: string) => {
    const saved = safety?.mute(peer, nickname);
    setWarning(saved ? undefined : "The mute could not be saved. Check device storage and your saved mutes.");
    bump();
  };

  const report = (m: Member) => {
    if (pending !== null) return;
    if (!confirm(`Report ${m.nickname} for abusive drawings or messages?\nThis logs the report for the operator; it doesn't notify them.`)) return;
    if (net.report(m.id)) setPending(m.id);
  };

  return (
    <div className="people-panel shell-section" role="dialog" aria-label="People in this room"
      data-state={open ? "open" : "closed"} inert={!open}>
      {others.length === 0 && <p className="people-empty">Nobody else is here yet. Send a friend the invite link.</p>}
      <ul>
        {others.map((m) => {
          const peer = m.peer && m.peer !== net.me?.peer ? m.peer : undefined;
              const muted = net.isMuted(m.id) || Boolean(peer && safety?.isMuted(peer));
              const blocked = peer && safety?.isBlocked(peer);
          return (
            <li key={m.id}>
              <span className="swatch" style={{ background: FAVORITE_COLORS[m.color] }} />
              {/* Rendered as text by React: nicknames can never inject markup. */}
              <span className="nick">{m.nickname}</span>
                  <button onClick={() => {
                    if (peer && safety) mute(peer, muted ? undefined : m.nickname);
                    if (muted) net.unmute(m.id);
                    else if (!peer || !safety) net.mute(m.id);
                  }}>{muted ? "Unmute" : "Mute"}</button>
                  {peer && safety?.supported && <button disabled={!canBlock || (!blocked && blockLimit)}
                title={blockLimit && !blocked ? "Unblock someone to add another block" : undefined}
                onClick={() => net.changeBlock(peer, !blocked)}>{blocked ? "Unblock" : "Block"}</button>}
              <button onClick={() => report(m)} disabled={reported.has(m.id) || pending !== null}>
                {reported.has(m.id) ? "Reported" : pending === m.id ? "Reporting…" : "Report"}
              </button>
            </li>
          );
        })}
      </ul>
      {saved.length > 0 && <details>
        <summary>Saved mutes and blocks</summary>
        <ul>{saved.map(({ peer, nickname, muted, blocked }) => <li key={peer}>
          <span className="nick">{nickname}</span>
              {muted && <button onClick={() => mute(peer)}>Unmute</button>}
          {blocked && <button disabled={!canBlock} onClick={() => net.changeBlock(peer, false)}>Unblock</button>}
        </li>)}</ul>
      </details>}
      {warning && <p role="status">{warning}</p>}
      <p className="people-note">{safety?.supported
        ? "Mutes hide new drawings on this device. Blocks stop drawings between recognized guests in this invitation’s rooms."
        : "Muting hides new drawings on this device for the current chat seat."}</p>
    </div>
  );
}
