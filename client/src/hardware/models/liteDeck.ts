import { MathUtils, Vector3 } from "three";
import { DEPTH, R, W } from "../dims";
import { profiledSlab, roundedRectShape, type FaceHeight, type FaceRecess } from "../geometry";

// The assembled lid and hinge span the full width. The base sidewalls sit just inside them.
export const LITE_BASE_WIDTH = W - 0.078;
export const LITE_BASE_FRONT_RADIUS = 0.46;
export const LITE_BASE_REAR_RADIUS = 0.47;
export const LITE_TOUCH_SEAT = { width: 6.914, depth: 5.355, x: 0.003, z: 3.438, yaw: 0.003, radius: 0.105 };

const seatSin = Math.sin(LITE_TOUCH_SEAT.yaw);
const seatCos = Math.cos(LITE_TOUCH_SEAT.yaw);

const INDICATOR_WEBS = [5.395, 5.598, 6.038, 6.225, 6.438];
const WEB_HALF_WIDTH = 0.057;

// The back edge of the trough runs at a slight angle between the bearings.
function troughRear(x: number) {
  return 0.466 + (x < 0 ? 0.017 : 0.010) * MathUtils.clamp(x / 4.9, -1, 1);
}

/** Height from the parting plane. The LCD seat is level, with a molded shoulder
 * running down to the controls and a transverse trough under the hinge. */
function deckMolding(x: number, z: number) {
  const { width, depth, radius, z: centre } = LITE_TOUCH_SEAT;
  const side = Math.abs(x);
  // Resolve the slightly angled aperture in its own frame.
  const seatX = (x - LITE_TOUCH_SEAT.x) * seatCos - (z - centre) * seatSin;
  const seatZ = (x - LITE_TOUCH_SEAT.x) * seatSin + (z - centre) * seatCos;
  const dx = Math.max(0, Math.abs(seatX) - width / 2 + radius);
  const dz = Math.max(0, seatZ - depth / 2 + radius);
  // The shoulder continues back to the barrel at full width.
  const u = x / (W / 2);
  const v = (z - centre) / centre;
  const sideRun = 0.293 + 0.028 * (x / (width / 2)) * v;
  const frontRun = 0.232 + 0.096 * Math.min(1, side / (width / 2)) + 0.017 * x / (width / 2);
  const distance = Math.max(0, Math.hypot(dx, dz) - radius);
  const run = MathUtils.lerp(sideRun, frontRun, dz / Math.max(dx + dz, radius));
  const shoulder = Math.exp(-((distance / run) ** 1.6));
  // The wings bow lengthwise and have a slight diagonal twist about the level LCD seat.
  // The D-pad wing dishes slightly where it meets the shoulder of the bezel.
  const padDish = 0.012 * Math.exp(-(((x + 4.15) / 0.72) ** 2))
    * Math.max(0, 1 - ((z - 3.85) / 3.45) ** 2);
  const wing = -0.202 - padDish - 0.015 * u * u + 0.009 * u * v + 0.013 * v * v
    - 0.013 * (0.75 + 0.25 * u) * MathUtils.smoothstep(side, 5.5, 6.55) * (1 - MathUtils.smoothstep(z, 1.4, 6.1))
    - 0.019 * (1 - MathUtils.smoothstep(side, 0, 3.5)) * MathUtils.smoothstep(z, 6.12, 6.83)
    - (0.008 + 0.002 * u) * MathUtils.smoothstep(z, 6.24, 6.66);
  // A slight crown bridges the hinge and the rear edge of the fitted bezel.
  const seatRear = centre - depth / 2;
  const crown = 0.036 * (1 - MathUtils.smoothstep(Math.abs(x + 0.45), 0, 3.9))
    * (1 - MathUtils.smoothstep(z, 0.708, seatRear));
  const rearLip = 0.024 * (1 - MathUtils.smoothstep(Math.abs(seatZ + depth / 2), 0.005, 0.045))
    * (1 - MathUtils.smoothstep(Math.abs(seatX), width / 2 - radius, width / 2 + radius));
  // The long left shoulder dips slightly beside the middle of the display.
  const seatBow = 0.016 * Math.exp(-(((seatX + width / 2) / 0.30) ** 2))
    * Math.max(0, 1 - (seatZ / (depth / 2)) ** 2);
  // The front of the bezel pocket breaks into a short rounded lip before
  // the wider shoulder. The rim is deeper on the D-pad side.
  const frontLip = (0.026 - 0.007 * x / (width / 2))
    * (1 - MathUtils.smoothstep(Math.abs(seatZ - depth / 2), 0.008, 0.064))
    * (1 - MathUtils.smoothstep(Math.abs(seatX), width / 2 - radius, width / 2 + radius));
  const deck = wing * (1 - shoulder) + crown - rearLip - frontLip - seatBow;
  if (z >= 0.54) return deck;
  const end = MathUtils.smoothstep(side, 1.2, 4.7);
  const rearEdge = troughRear(x);
  const rearRoll = MathUtils.clamp((-z - rearEdge + 0.040) / 0.040, 0, 1);
  const trough = -0.331 - 0.029 * end - 0.013 * u + 0.032 * MathUtils.smoothstep(-z, 0.33, 0.415)
    - 0.116 * (1 - Math.sqrt(1 - rearRoll * rearRoll));
  const rise = (0.400 - 0.020 * end + 0.018 * u) * (Math.max(0, z + 0.031) / 0.54) ** 2.7;
  // The indicator cap keys into a flat on the right end of the trough.
  const indicatorSeat = MathUtils.smoothstep(x, 4.958, 5.038) * (1 - MathUtils.smoothstep(z, 0.448, 0.480));
  let seat = -0.363 - 0.019 * MathUtils.smoothstep(x, 5.25, 6.55);
  if (x > 5.30 && z > 0.12) {
    // Five molded webs tie the two lens-carrier bosses to the front wall.
    const rib = INDICATOR_WEBS.reduce((nearest, cx) => Math.min(nearest, Math.abs(x - cx)), Infinity);
    const start = x < 6.09 ? 0.25 : x < 6.30 ? 0.19 : 0.11;
    seat += 0.073 * (1 - MathUtils.smoothstep(rib, 0.028, WEB_HALF_WIDTH + 0.012)) * MathUtils.smoothstep(z, start, start + 0.045);
    seat += 0.016 * MathUtils.smoothstep(z, 0.42, 0.46);
  }
  return MathUtils.lerp(Math.min(deck, trough + rise), seat, indicatorSeat);
}

const baseCentre = DEPTH / 2 - R;

// The front wall sweeps back on either side of the Game Pak cover. Both
// halves of the base follow that wall up to their parting line.
export function liteBaseFrontSetback(x: number) {
  return 0.014 + 0.017 * MathUtils.smoothstep(Math.abs(x), 2.75, 5.15);
}

// The left end of the deck lip projects slightly beyond the pan joint.
function leftLipReach(x: number) {
  return 0.022 * MathUtils.smoothstep(-x, 2.75, 5.15);
}

// The deck lip follows the recessed front face of the fitted Game Pak cover.
function frontSetback(x: number, upper: number) {
  const cover = 0.012 * (1 - MathUtils.smoothstep(Math.abs(x), 0, 3.10));
  return liteBaseFrontSetback(x) + upper * (cover - leftLipReach(x));
}

function deckZ(x: number, z: number, upper = 1) {
  // The trough stops in front of the rear pan and blends into the knuckle mounts.
  const rearSetback = (R - troughRear(x)) * (1 - MathUtils.smoothstep(Math.abs(x), 4.85, 5.12));
  return z - frontSetback(x, upper) * MathUtils.smoothstep(z, 6.60, 6.72)
    + rearSetback * (1 - MathUtils.smoothstep(z, -R, -0.40));
}

/** Rounded distance to the outside case, including the plan-view corners. */
function rimInset(x: number, localZ: number, radius: number) {
  const dx = Math.abs(x) - LITE_BASE_WIDTH / 2 + radius;
  const dz = Math.abs(localZ) - DEPTH / 2 + radius;
  return radius - Math.hypot(Math.max(dx, 0), Math.max(dz, 0)) - Math.min(Math.max(dx, dz), 0);
}

export const liteInnerBottomHeight: FaceHeight = (x, z) => {
  const localZ = z - baseCentre + frontSetback(x, 1) * MathUtils.smoothstep(z, 6.60, 6.72);
  const radius = localZ < 0 ? LITE_BASE_REAR_RADIUS : LITE_BASE_FRONT_RADIUS;
  const outer = rimInset(x, localZ, radius);
  const inset = localZ < 0 ? outer : rimInset(x, localZ, radius + 0.04 * MathUtils.smoothstep(outer, 0.022, 0.080));
  // The molded sidewall rises to the closed lid just outside the control deck.
  const barrel = (1 - MathUtils.smoothstep(Math.abs(x), 6.15, 6.53))
    * (1 - MathUtils.smoothstep(z, -0.38, -0.27));
  // The removable right knuckle covers the end of the trough. Its mount
  // follows the rounded end all the way to the sidewall.
  const capEnd = Math.max(0, x - (W / 2 - LITE_BASE_REAR_RADIUS));
  const capRadius = Math.hypot(capEnd, Math.max(0, z - 0.28));
  const fixedBearing = MathUtils.smoothstep(x, 4.958, 5.038) * (1 - MathUtils.smoothstep(capRadius, 0.47, 0.50))
    * (1 - MathUtils.smoothstep(z, 0.45, 0.53));
  const bearing = Math.max(barrel, fixedBearing);
  const sideClearance = LITE_BASE_WIDTH / 2 - Math.abs(x);
  const frontClearance = DEPTH / 2 - localZ;
  const front = MathUtils.smoothstep(sideClearance - frontClearance, -0.15, 0.15);
  const frontJoint = Math.max(0.016, 0.040 + 0.010 * x / (W / 2) - liteBaseFrontSetback(x) + leftLipReach(x));
  // The inset molding drifts slightly to the right along the length of the pan.
  const along = MathUtils.clamp((z - baseCentre) / baseCentre, -1, 1);
  const sideJoint = 0.076 - (W - LITE_BASE_WIDTH) / 2 - (0.003 + 0.009 * x / (W / 2)) * along;
  const joint = MathUtils.lerp(sideJoint, frontJoint, front);
  const sideRoll = 0.036 - 0.010 * along * x / (W / 2);
  const roll = MathUtils.lerp(sideRoll, 0.057 - 0.017 * MathUtils.smoothstep(-x, 2, 5), front)
    * (1 - MathUtils.smoothstep(inset, joint - 0.004, joint + 0.036));
  const lip = MathUtils.smoothstep(inset, 0.008, Math.max(0.018, joint * MathUtils.lerp(0.66, 0.60, front)));
  return MathUtils.lerp(-0.018 * front, deckMolding(x, z) - roll * (1 - bearing), Math.max(lip, bearing));
};

function liteDeckProfile(thickness: number) {
  return {
    sections: [-0.47, -0.46, -0.45, -0.44, -0.42, -0.40, -0.31, 0, 0.12, 0.22, 0.29, 0.35, 0.40, 0.43, 0.45, 0.458, 0.465, 0.472, 0.481, 0.50, 0.54,
      0.66, 0.705, 0.735, 0.76, 1.60, 3.45, 4.95, 6.05, 6.11, 6.13, 6.15, 6.18, 6.21, 6.31, 6.43, 6.57, 6.69, 6.78, 6.83, 6.85]
      .map(z => z - baseCentre),
    crossSections: [-1, 1].flatMap(side => [1.4, 2.90, 3.00, 3.10, 3.37, 3.46, 3.53, 3.61, 3.71, 3.83, 4.00, 4.24, 6.50, 6.54, 6.58]
      .map(x => side * x)).concat(4.958, 4.99, 5.014, 5.038, INDICATOR_WEBS.flatMap(x => [x - WEB_HALF_WIDTH, x, x + WEB_HALF_WIDTH]))
      .sort((a, b) => a - b),
    height: (y: number, localZ: number, x: number) => {
      const offset = liteInnerBottomHeight(x, deckZ(x, localZ + baseCentre));
      // Spread the full deck relief across the wall. A short blend can fold
      // the rear skirt back through the shoulder when the relief is deep.
      const wall = MathUtils.clamp((y + thickness / 2) / thickness, 0, 1);
      return y + offset * wall;
    },
  };
}

/** The shell turns back inside the parting lip before meeting the inset deck. */
export function liteDeckGeometry(recesses: FaceRecess[], thickness: number, preview = false) {
  const rings = [0.010, 0.017, 0.026, 0.040, 0.055, 0.066, 0.078, 0.115, 0.153].map(inset => {
    const outline = roundedRectShape(LITE_BASE_WIDTH - 2 * inset, DEPTH - 2 * inset,
      LITE_BASE_REAR_RADIUS - inset,
      LITE_BASE_FRONT_RADIUS - inset + 0.04 * MathUtils.smoothstep(inset, 0.022, 0.080)).getPoints(10);
    outline.pop();
    return { outline, drop: 0 };
  });
  const geometry = profiledSlab({
    w: LITE_BASE_WIDTH, d: DEPTH, t: thickness, preview,
    rRear: LITE_BASE_REAR_RADIUS, rFront: LITE_BASE_FRONT_RADIUS,
    bevelBottom: 0, bevelTop: 0.017, topRoll: [0.008, 0.008],
    openBottom: true, straightSegments: 4,
    depthProfile: liteDeckProfile(thickness), topRecesses: [{ rings, recesses }],
  });
  // Triangulation around the controls creates long, thin triangles. Shade the
  // uninterrupted molding by its tangent while preserving the socket walls.
  const { position, normal } = geometry.attributes;
  const tangent = new Vector3();
  const delta = 0.0001;
  const draftHeight = 0.18;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const originalZ = position.getZ(i) + baseCentre;
    const y = position.getY(i);
    const upper = MathUtils.smoothstep(y, -thickness / 2, -thickness / 2 + draftHeight);
    const z = deckZ(x, originalZ, upper);
    position.setZ(i, z - baseCentre);
    if ((originalZ > 6.60 || originalZ < -0.40) && normal.getZ(i) !== 0) {
      const slope = (deckZ(x + delta, originalZ, upper) - deckZ(x - delta, originalZ, upper)) / (2 * delta);
      const stretch = (deckZ(x, originalZ + delta, upper) - deckZ(x, originalZ - delta, upper)) / (2 * delta);
      tangent.fromBufferAttribute(normal, i);
      tangent.z /= stretch;
      tangent.x -= slope * tangent.z;
      if (originalZ > 6.60 && upper > 0 && upper < 1) {
        const t = (y + thickness / 2) / draftHeight;
        tangent.y -= (deckZ(x, originalZ) - deckZ(x, originalZ, 0)) * 6 * t * (1 - t) / draftHeight * tangent.z;
      }
      tangent.normalize();
      normal.setXYZ(i, tangent.x, tangent.y, tangent.z);
    }
    if (Math.abs(position.getY(i) - thickness / 2 - liteInnerBottomHeight(x, z)) > 1e-5) continue;
    const dx = liteInnerBottomHeight(x + delta, z) - liteInnerBottomHeight(x - delta, z);
    const dz = liteInnerBottomHeight(x, z + delta) - liteInnerBottomHeight(x, z - delta);
    tangent.set(-dx, 2 * delta, -dz).normalize();
    normal.setXYZ(i, tangent.x, tangent.y, tangent.z);
  }
  return geometry;
}
