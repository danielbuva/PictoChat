import { profiledSlab, type FaceHeight } from "../geometry";

export * from "./originalDSSurfaces";
export * from "./liteSurfaces";
export * from "./dsiSurfaces";
export * from "./dsiXLSurfaces";

/** Keep the LCD flat and extend its moulded support down into the curved shell. */
export function screenSeat(surface: FaceHeight, w: number, d: number, radius: number, x: number, z: number) {
  let min = Infinity;
  let max = -Infinity;
  for (let row = 0; row <= 8; row++) {
    for (let column = 0; column <= 8; column++) {
      const y = surface(x + w * (column / 8 - 0.5), z + d * (row / 8 - 0.5));
      min = Math.min(min, y);
      max = Math.max(max, y);
    }
  }
  return {
    geometry: profiledSlab({ w, d, t: 0.08 + max - min, rRear: radius, rFront: radius, bevelBottom: 0.02, bevelTop: 0.03 }),
    supportY: (min + max) / 2 - 0.03,
    screenY: max + 0.012,
  };
}
