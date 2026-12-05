import { useLayoutEffect, useSyncExternalStore } from "react";
import { audioRunning, getVolume, installAudioUnlock, onAudioState, onVolume, unlockAudio } from "../os/sound";

export function SoundUnlock() {
  const running = useSyncExternalStore(onAudioState, audioRunning);
  useLayoutEffect(() => {
    if (!running) return installAudioUnlock();
  }, [running]);
  const muted = useSyncExternalStore(onVolume, () => getVolume() === 0);
  if (running || muted || typeof AudioContext === "undefined") return null;

  return <button type="button" className="sound-unlock" onClick={e => unlockAudio(e.nativeEvent)}>Enable sound</button>;
}
