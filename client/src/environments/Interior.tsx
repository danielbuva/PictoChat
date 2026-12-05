import { useEffect, useMemo } from "react";
import { useThree } from "@react-three/fiber";
import type { Group } from "three";
import { disposeRoom } from "./geometry";

export type InteriorProps = { low: boolean; anisotropy: number; floor: number };
export type BuildRoom = (low: boolean, anisotropy: number) => Group;
export function Interior({ build, low, anisotropy, floor }: InteriorProps & { build: BuildRoom }) {
  const gl = useThree(s => s.gl);
  const room = useMemo(() => build(low, Math.min(anisotropy, gl.capabilities.getMaxAnisotropy())), [build, low, anisotropy, gl]);
  useEffect(() => () => disposeRoom(room), [room]);
  return <primitive object={room} position-y={floor} />;
}

export const lighting = {
  day: { background: "#d9e5e7", sky: "#fff4df", bounce: "#d4b898", ambient: 0.88, key: "#ffeed9", intensity: 1.75, fill: "#e6f1ff", fillIntensity: 0.48, rim: 0.52, reflections: 0.68 },
  sunset: { background: "#dab3a1", sky: "#ffe3bd", bounce: "#a67b70", ambient: 0.60, key: "#ffb483", intensity: 1.62, fill: "#b7c6f4", fillIntensity: 0.41, rim: 0.34, reflections: 0.36 },
  night: { background: "#29374c", sky: "#b5c8ed", bounce: "#6e6170", ambient: 0.19, key: "#a7bff7", intensity: 0.29, fill: "#ffc3a1", fillIntensity: 0.21, rim: 0.11, reflections: 0.11 },
};
