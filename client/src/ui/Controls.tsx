import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { BUTTON_LABELS, DS_BUTTONS, isBindableKey, useControls, type KeyboardSlot } from "../input/bindings";
import { hardwareFeedbackEnabled, setHardwareFeedback } from "../hardware/feedback";
import "./controls.css";

// Index order follows the Gamepad API's standard layout.
const GAMEPAD_NAMES = [
  "Bottom face button", "Right face button", "Left face button", "Top face button",
  "Left bumper", "Right bumper", "Left trigger", "Right trigger",
  "Center left", "Center right", "Left stick click", "Right stick click",
  "D-pad up", "D-pad down", "D-pad left", "D-pad right", "Center button",
];

function keyName(code: string) {
  if (code === "ShiftRight") return "Right Shift";
  if (code === "ShiftLeft") return "Left Shift";
  if (code.startsWith("Arrow")) return `${code.slice(5)} Arrow`;
  return code.replace(/^(Key|Digit)(?=[A-Z0-9]$)/, "").replace(/([a-z])([A-Z])/g, "$1 $2");
}

export default function Controls({ back }: { back: () => void }) {
  const { keyboard, gamepad, setKeyboard, setGamepad, reset } = useControls();
  const [capture, setCapture] = useState<KeyboardSlot | null>(null);
  const [notice, setNotice] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);

  useLayoutEffect(() => heading.current?.focus(), []);

  const captureKey = (slot: KeyboardSlot, label: string, e: KeyboardEvent<HTMLButtonElement>) => {
    if (capture !== slot || e.key === "Tab") return;
    e.preventDefault();
    if (e.repeat) return;
    if (e.key === "Escape") {
      setCapture(null);
      setNotice("Key change canceled.");
      return;
    }
    if (!isBindableKey(e.code) || e.metaKey || e.ctrlKey || e.altKey) return;
    setKeyboard(slot, e.code);
    setCapture(null);
    setNotice(`${label} now uses ${keyName(e.code)}.`);
  };

  const keyButton = (slot: KeyboardSlot, label: string) => (
    <button
      type="button"
      aria-label={`Keyboard ${label}, ${keyName(keyboard[slot])}`}
      aria-pressed={capture === slot}
      onClick={(e) => {
        e.currentTarget.focus();
        setCapture(slot);
        setNotice(`Press a key for ${label}, or Escape to cancel.`);
      }}
      onBlur={() => {
        if (capture !== slot) return;
        setCapture(null);
        setNotice("Key change canceled.");
      }}
      onKeyDown={(e) => captureKey(slot, label, e)}
    >
      {capture === slot ? "Press a key…" : keyName(keyboard[slot])}
    </button>
  );

  return (
    <div className="games-panel controls-panel" role="dialog" aria-labelledby="controls-title">
      <div className="games-head">
        <h2 id="controls-title" ref={heading} tabIndex={-1}>Controls</h2>
        <button type="button" onClick={back}>Back to game cards</button>
      </div>
      <label className="games-note"><input type="checkbox" defaultChecked={hardwareFeedbackEnabled()}
        onChange={e => setHardwareFeedback(e.currentTarget.checked)} /> Hardware sounds and vibration</label>
      <p className="games-note">Choose a binding to change it. If it is already in use, the two controls swap bindings.</p>
      <p className="games-note">In PictoChat, typing and arrow keys work as usual. The controller’s left stick moves the D-pad.</p>
      <p className="controls-notice" role="status">{notice}</p>
      <table>
        <thead><tr><th scope="col">DS button</th><th scope="col">Keyboard</th><th scope="col">Controller</th></tr></thead>
        <tbody>
          {DS_BUTTONS.map((button) => {
            const label = BUTTON_LABELS[button];
            return (
              <tr key={button}>
                <th scope="row">{label}</th>
                <td>{keyButton(button, label)}</td>
                <td>
                  <select aria-label={`Controller ${label}`} value={gamepad[button]} onChange={(e) => {
                    const index = Number(e.target.value);
                    setGamepad(button, index);
                    setNotice(`${label} now uses ${GAMEPAD_NAMES[index]}.`);
                  }}>
                    {GAMEPAD_NAMES.map((name, index) => <option key={name} value={index}>{name}</option>)}
                  </select>
                </td>
              </tr>
            );
          })}
          <tr><th scope="row">B (alternate)</th><td>{keyButton("B_ALTERNATE", "B alternate")}</td><td /></tr>
        </tbody>
      </table>
      <button type="button" onClick={() => {
        reset();
        setNotice("Default controls restored.");
      }}>Reset to defaults</button>
    </div>
  );
}
