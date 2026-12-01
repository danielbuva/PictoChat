import { useRef, useState } from "react";
import { MathUtils, type Group } from "three";

interface OrbitAngles {
  enabled: boolean;
  getAzimuthalAngle(): number;
  getPolarAngle(): number;
}

/** Tiny reaction to orbiting and lid movement while the console sits on the table. */
export function useConsoleSway() {
  const [reduced] = useState(() => matchMedia("(prefers-reduced-motion: reduce)").matches);
  const motion = useRef<{ azimuth: number; polar: number; lid: number; orbiting: boolean } | null>(null);

  return (console: Group, orbit: OrbitAngles | null, inspect: boolean, lid: number, tableY: number, width: number, depth: number, dt: number) => {
    const azimuth = orbit?.getAzimuthalAngle() ?? 0;
    const polar = orbit?.getPolarAngle() ?? 0;
    const orbiting = inspect && !!orbit?.enabled;
    const previous = motion.current;
    const orbitMoved = previous?.orbiting && orbiting && !reduced;
    const azimuthTravel = orbitMoved ? azimuth - previous.azimuth : 0;
    const yaw = Math.atan2(Math.sin(azimuthTravel), Math.cos(azimuthTravel));
    const pitch = orbitMoved ? polar - previous.polar : 0;
    const lidTravel = previous && !reduced ? lid - previous.lid : 0;
    if (previous) Object.assign(previous, { azimuth, polar, lid, orbiting });
    else motion.current = { azimuth, polar, lid, orbiting };

    const ease = 1 - Math.exp(-dt * 14);
    const clamp = (v: number, limit: number) => MathUtils.clamp(v, -limit, limit);
    console.position.x = MathUtils.lerp(console.position.x, clamp(-yaw * 3.6, 0.34), ease);
    console.position.z = MathUtils.lerp(console.position.z, clamp(pitch * 2.7 + lidTravel * 2.6, 0.24), ease);
    console.rotation.x = MathUtils.lerp(console.rotation.x, clamp(pitch * 0.34 + lidTravel * 0.43, 0.032), ease);
    console.rotation.z = MathUtils.lerp(console.rotation.z, clamp(yaw * 0.32, 0.041), ease);
    const lift = Math.abs(console.rotation.x) * depth + Math.abs(console.rotation.z) * width / 2;
    console.position.y = tableY + lift;
  };
}
