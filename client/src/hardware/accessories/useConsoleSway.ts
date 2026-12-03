import { useRef, useState } from "react";
import { MathUtils, type Group } from "three";
import { MOTION_EPSILON } from "../sceneMotion";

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
    if (previous) {
      previous.azimuth = azimuth;
      previous.polar = polar;
      previous.lid = lid;
      previous.orbiting = orbiting;
    } else motion.current = { azimuth, polar, lid, orbiting };

    const { position, rotation } = console;
    if (!yaw && !pitch && !lidTravel && !position.x && !position.z && !rotation.x && !rotation.z) {
      if (position.y !== tableY) position.y = tableY;
      return;
    }
    const ease = 1 - Math.exp(-dt * 14);
    const move = (current: number, target: number, limit: number) => {
      const clamped = MathUtils.clamp(target, -limit, limit);
      return Math.abs(current - clamped) < MOTION_EPSILON ? clamped : MathUtils.lerp(current, clamped, ease);
    };
    position.x = move(position.x, -yaw * 3.6, 0.34);
    position.z = move(position.z, pitch * 2.7 + lidTravel * 2.6, 0.24);
    rotation.x = move(rotation.x, pitch * 0.34 + lidTravel * 0.43, 0.032);
    rotation.z = move(rotation.z, yaw * 0.32, 0.041);
    const lift = Math.abs(rotation.x) * depth + Math.abs(rotation.z) * width / 2;
    position.y = tableY + lift;
  };
}
