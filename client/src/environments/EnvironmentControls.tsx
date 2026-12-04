import { hasRoomLighting, setRoom, useRoom, type Daylight, type Room } from "./preference";

function options(choices: string[]) {
  return choices.map(choice => <option key={choice} value={choice}>{choice[0].toUpperCase() + choice.slice(1)}</option>);
}

export default function EnvironmentControls() {
  const { room, daylight, failed } = useRoom();
  return <>
    <label>Scene<select value={room} onChange={e => setRoom({ room: e.target.value as Room })}>
      {options(["minimal", "desk", "bedroom", "none"])}
    </select></label>
    {hasRoomLighting(room) && <label>Lighting<select value={daylight} onChange={e => setRoom({ daylight: e.target.value as Daylight })}>
      {options(["day", "sunset", "night"])}
    </select></label>}
    {failed && <p role="alert">Scene unavailable. <button onClick={() => useRoom.setState(s => ({ failed: false, attempt: s.attempt + 1 }))}>Retry</button></p>}
  </>;
}
