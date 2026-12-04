import { hasRoomLighting, setRoom, useRoom, type Daylight, type Room } from "./preference";

export default function EnvironmentControls() {
  const { room, daylight, failed } = useRoom();
  return <>
    <label>Scene<select value={room} onChange={e => setRoom({ room: e.target.value as Room })}>
      <option value="minimal">Minimal</option><option value="desk">Desk</option><option value="bedroom">Bedroom</option><option value="none">None</option>
    </select></label>
    {hasRoomLighting(room) && <label>Lighting<select value={daylight} onChange={e => setRoom({ daylight: e.target.value as Daylight })}>
      <option value="day">Day</option><option value="sunset">Sunset</option><option value="night">Night</option>
    </select></label>}
    {failed && <p role="alert">Scene could not load. <button type="button" onClick={() => useRoom.setState(s => ({ failed: false, attempt: s.attempt + 1 }))}>Retry</button></p>}
  </>;
}
