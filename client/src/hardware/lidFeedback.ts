import type { ClamshellDimensions } from "./models/dimensions";

// A stop can click again once the hinge has travelled roughly three degrees away.
const REARM_DISTANCE = 0.018;

export function lidOpenStops(dims?: ClamshellDimensions) {
  if (!dims) return [1];
  return [...(dims.openStops ?? [dims.playAngle]).map(angle => angle / dims.maxAngle), 1];
}

/** Observe the rendered hinge. A spring can report a contact between rendered frames. */
export function createLidContacts(openStops: readonly number[], play: (open: boolean, speed: number) => void) {
  const stops = [0, ...new Set(openStops)].map(value => ({ value, latched: false }));
  return (before: number, after: number, motion?: { speed: number; stop?: number }) => {
    for (const stop of stops) {
      const { value } = stop;
      const reached = motion && (motion.stop !== undefined ? motion.stop === value :
        value === 0 ? before > 0 && after === 0 : before < value && after >= value);
      if (reached && !stop.latched) {
        stop.latched = true;
        play(value > 0, motion.speed);
      }
      if (Math.abs(after - value) > REARM_DISTANCE) stop.latched = false;
    }
  };
}
