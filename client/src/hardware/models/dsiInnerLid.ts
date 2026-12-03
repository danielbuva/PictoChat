import * as THREE from "three";
import { profiledSlab, roundedRectContour, type FaceRecess } from "../geometry";
import { DSI_DIMENSIONS } from "./dimensions";
import { dsiHingeClearance } from "./dsiDeck";
import { dsiInnerTopHeight } from "./dsiSurfaces";

const { width, topScreenZ, screenWidth, lidThickness } = DSI_DIMENSIONS;
// The dark window includes the inactive border around the fixed 4:3 LCD.
export const DSI_LCD_Z = topScreenZ + 0.156;
export const DSI_LCD_BORDER = 0.103;
export const DSI_LCD_VERTICAL_BORDER = 0.097;
export const DSI_LID_CORNERS = { rFront: width * 0.0312, rRear: 0.092 };
export const DSI_KNUCKLE_LENGTH = width * 0.133;
const frameDrop = 0.010;
const windowDrop = 0.055;
export const DSI_LCD_Y = -frameDrop - windowDrop;

// Build in face-up coordinates so the panel, pocket walls and floors share edges.
export function dsiInnerLidGeometry(thickness: number, centre: number, panelDepth: number) {
  const shadow = 1, insert = 2, black = 3, speakerLip = 4;
  type Level = [inset: number, drop: number, material?: number];
  function pocket(x: number, lidZ: number, w: number, d: number, radius: number,
    levels: Level[], floorMaterial = 0, recesses?: FaceRecess[]): FaceRecess {
    return {
      rings: levels.map(([inset, drop, materialIndex]) => ({
        outline: roundedRectContour(w - 2 * inset, d - 2 * inset, radius - inset)
          .map(p => p.set(p.x + x, p.y + centre - lidZ)), drop, materialIndex,
      })),
      floorMaterial, recesses,
    };
  }

  const lcdHeight = screenWidth * 0.75;
  const window = pocket(0, DSI_LCD_Z, screenWidth + 2 * DSI_LCD_BORDER + 0.030,
    lcdHeight + 2 * DSI_LCD_VERTICAL_BORDER + 0.030, 0.052,
    [[0, 0], [0.009, 0.007, shadow], [0.015, windowDrop, black]], black);
  const surround = pocket(0, DSI_LCD_Z + 0.029, screenWidth + 0.68, lcdHeight + 0.696, 0.13,
    [[0, 0], [0.004, 0.002], [0.012, 0.014, shadow],
      [0.021, frameDrop, insert]], insert, [window]);
  const recesses = [surround];
  const padLevels: Level[] = [[0, 0], [0.006, 0.0008], [0.014, 0.0022],
    [0.023, 0.0011, insert], [0.031, 0.0004, insert]];
  const coverLevels: Level[] = [[0, 0], [0.007, 0.0005], [0.013, 0.0011, insert],
    [0.019, 0.0004, insert]];
  for (const side of [-1, 1]) {
    const x = side * width * 0.382;
    const speaker = pocket(x, 2.189, 0.573, 0.241, 0.1205,
      [[0, 0], [0.007, 0.0007], [0.015, 0.0035, speakerLip], [0.023, 0.009, speakerLip],
        [0.030, 0.018, shadow], [0.035, 0.030, black], [0.038, 0.048, black]], black);
    // Offset the throat slightly to expose the lower bevel to light.
    for (const ring of speaker.rings.slice(2)) {
      for (const point of ring.outline) point.y -= 0.006 * ring.drop / 0.048;
    }
    recesses.push(speaker);
    recesses.push(pocket(x, 6.29, 0.405, 0.405, 0.085, coverLevels, insert));
    recesses.push(pocket(x, 1.035, 0.405, 0.405, 0.091, coverLevels, insert));
    recesses.push(pocket(side * (width / 2 - 0.245), 6.07, 0.172, 0.92, 0.057, padLevels, insert));
  }

  // A fine parting line lies on the shoulder of the roll, before the face levels off.
  const rimProfile: [number, number][] = [
    [0, 0], [0.02, 0.20], [0.08, 0.39], [0.17, 0.55], [0.23, 0.62],
    [0.27, 0.60], [0.31, 0.69], [0.42, 0.81], [0.60, 0.92], [0.80, 0.98], [1, 1],
  ];
  // Section the hinge-facing wall at the ends of the cylindrical clearance.
  const splitX = width / 2 - DSI_KNUCKLE_LENGTH;
  const geometry = profiledSlab({
    w: width, d: panelDepth, t: thickness,
    rRear: DSI_LID_CORNERS.rFront, rFront: DSI_LID_CORNERS.rRear,
    bevelBottom: 0.005, bevelTop: 0.037, topRoll: [0.112, 0.112, 0.048],
    topRollProfile: rimProfile, ellipticalRollCorners: true,
    sidewallSegments: 8, topRecesses: recesses,
    depthProfile: { axis: "x", sections: [-splitX - 0.012, -splitX, splitX, splitX + 0.012], height: y => y },
    offset: (x, z) => dsiInnerTopHeight(x, centre - z),
  }).rotateX(Math.PI);
  const { position, normal } = geometry.attributes;
  dsiHingeClearance(geometry, -panelDepth / 2, (thickness - lidThickness) / 2, splitX);
  // Keep the broad flat fields from sharing smoothed normals with the pocket walls.
  const flatLevels = [0, 0.0004, frameDrop, -DSI_LCD_Y, 0.048];
  for (let i = 0; i < position.count; i++) {
    const drop = position.getY(i) + thickness / 2;
    if (flatLevels.some(level => Math.abs(drop - level) < 1e-5)) {
      normal.setXYZ(i, 0, -1, 0);
    }
  }
  return geometry;
}

// Short molded lands join the lid to the inner arc of each knuckle. Their
// leading edges follow the cylinder tangent, leaving the hinge pin and radius fixed.
export function dsiHingeLand(length: number, radius: number, endCap = false) {
  // The rotating center molding meets the barrel tangentially. Over the fixed
  // end caps the return is shorter to leave clearance for the LED windows.
  const start = endCap ? 0.405 : 0.397;
  const tangentY = -Math.sqrt(radius ** 2 - start ** 2);
  const slope = -start / tangentY;
  const end = endCap ? 0.556 : 0.540;
  const faceY = -DSI_DIMENSIONS.lidThickness / 2 - dsiInnerTopHeight(0, end);
  // Bury the end of each return inside the lid, clear of the thin face skin.
  const seatY = faceY + 0.044;
  const tangentRun = 0.009;
  const profile = new THREE.Shape();
  profile.moveTo(start, tangentY + 0.001);
  profile.bezierCurveTo(start + tangentRun, tangentY + slope * tangentRun,
    end - 0.065, seatY, end, seatY);
  profile.lineTo(end, -0.055);
  profile.lineTo(start, tangentY + 0.045);
  profile.closePath();
  // Extrusion coordinates are (lid Z, lid Y, -lid X).
  return new THREE.ExtrudeGeometry(profile, {
    depth: length - 0.018, bevelEnabled: true, bevelThickness: 0.009, bevelSize: 0.001,
    bevelSegments: 3, curveSegments: 16,
  }).translate(0, 0, -(length - 0.018) / 2).rotateY(-Math.PI / 2);
}
