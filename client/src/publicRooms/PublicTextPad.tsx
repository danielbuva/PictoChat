import { useEffect, useRef, useState } from "react";
import { PUBLIC_TEXT_LIMIT, publicTextAllowed } from "@dualscreen/shared";
import {
  convertKana, K_BACK, K_CAPS, K_DAKUTEN, K_ENTER, K_HANDAKUTEN, K_HIRAGANA, K_KATAKANA, K_SHIFT, K_SMALL,
  K_SPACE, KEYBOARDS, KEYBOARD_MODES, moveCursor, type KeyboardMode,
} from "../apps/picturechat/keyboard";

const labels: Record<string, string> = {
  roman: "Letters", accent: "Accents", kana: "Kana", symbol: "Symbols", emoji: "Icons",
  [K_BACK]: "Backspace", [K_CAPS]: "Caps lock", [K_SHIFT]: "Shift", [K_ENTER]: "Send from keyboard",
  [K_SPACE]: "Space", [K_HIRAGANA]: "Hiragana", [K_KATAKANA]: "Katakana",
  [K_DAKUTEN]: "Voicing mark", [K_HANDAKUTEN]: "Semi-voicing mark", [K_SMALL]: "Small kana",
};
const directions = {
  ArrowUp: "UP", ArrowDown: "DOWN", ArrowLeft: "LEFT", ArrowRight: "RIGHT",
} as const;

export default function PublicTextPad({ sent, busy, postingPaused, send }: {
  sent: string; busy: boolean; postingPaused: boolean; send(text: string): void;
}) {
  const [mode, setMode] = useState<KeyboardMode>("roman");
  const [shift, setShift] = useState(false);
  const [caps, setCaps] = useState(false);
  const [kana, setKana] = useState(false);
  const [draft, setDraft] = useState("");
  const [problem, setProblem] = useState("");
  const [cursor, setCursor] = useState(0);
  const buttons = useRef<Array<HTMLButtonElement | null>>([]);
  const upper = mode === "kana" ? kana : shift !== caps;
  const keys = KEYBOARDS[mode].keys(upper);

  useEffect(() => { setDraft(""); }, [sent]);

  function submit() {
    const text = draft.trim();
    if (!text || busy || postingPaused) return;
    if (!publicTextAllowed(text)) {
      setProblem("Public messages cannot include links or abusive language.");
      return;
    }
    setProblem("");
    send(text);
  }

  function press(key: string) {
    setProblem("");
    switch (key) {
      case K_CAPS: setCaps(!caps); return;
      case K_SHIFT: setShift(!shift); return;
      case K_HIRAGANA: setKana(false); return;
      case K_KATAKANA: setKana(true); return;
      case K_ENTER: submit(); return;
    }
    const chars = Array.from(draft);
    if (key === K_BACK) {
      chars.pop();
      setDraft(chars.join(""));
      return;
    }
    if (key === K_DAKUTEN || key === K_HANDAKUTEN || key === K_SMALL) {
      const last = chars.pop();
      if (last) setDraft(chars.join("") + convertKana(last, key));
      return;
    }
    const next = draft + (key === K_SPACE ? " " : key);
    if (next.length <= PUBLIC_TEXT_LIMIT) setDraft(next);
    if (shift) setShift(false);
  }

  return <section aria-labelledby="public-text-heading">
    <h3 id="public-text-heading">Type a message</h3>
    <output className="public-text-draft" aria-label="Message draft" aria-live="off">{draft || "Your message"}</output>
    <p className="public-note" id="public-text-help">Choose characters below. Use the arrow keys to move between keys.</p>
    <label>Keyboard
      <select value={mode} disabled={busy} onChange={(event) => {
        setMode(event.currentTarget.value as KeyboardMode);
        setCursor(0);
        setShift(false);
      }}>
        {KEYBOARD_MODES.map((candidate) => <option key={candidate} value={candidate}>{labels[candidate]}</option>)}
      </select>
    </label>
    <div className="public-keys" role="group" aria-label="On-screen keyboard" aria-describedby="public-text-help">
      {[0, 1, 2, 3, 4].map((row) => <div key={row} className="public-key-row">
        {keys.map(({ key, label, w, row: keyRow }, index) => keyRow === row && <button
          key={index} ref={(button) => { buttons.current[index] = button; }} type="button"
          style={{ flexGrow: w }} disabled={busy} tabIndex={cursor === index ? 0 : -1}
          aria-label={labels[key] ?? key} aria-pressed={key === K_SHIFT ? shift : key === K_CAPS ? caps : undefined}
          onFocus={() => setCursor(index)} onClick={() => press(key)}
          onKeyDown={(event) => {
            const direction = directions[event.key as keyof typeof directions];
            if (!direction) return;
            event.preventDefault();
            const next = moveCursor(mode, upper, index, direction);
            setCursor(next);
            buttons.current[next]?.focus();
          }}>{label ?? key}</button>)}
      </div>)}
    </div>
    <div className="public-actions">
      <button type="button" disabled={!draft || busy} onClick={() => { setDraft(""); setProblem(""); }}>Clear text</button>
      <button type="button" className="public-primary" disabled={!draft.trim() || busy || postingPaused} onClick={submit}>Send text</button>
    </div>
    {problem && <p role="alert">{problem}</p>}
  </section>;
}
