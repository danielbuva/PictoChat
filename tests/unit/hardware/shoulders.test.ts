import { describe, expect, it } from "vitest";
import { Mesh, MeshBasicMaterial, Raycaster, Vector3 } from "three";
import {
  recessedOpening, roundedRectShape, SHOULDER_IDS, shoulderCap, shoulderMount, shoulderSeat,
} from "../../../client/src/hardware/geometry";
import { shoulderProfiles } from "../../../client/src/hardware/models/dimensions";

const models = Object.keys(shoulderProfiles) as (keyof typeof shoulderProfiles)[];
const material = new MeshBasicMaterial();
const rear = new Vector3(0, 0, 1);

describe.each(models)("%s shoulders", model => {
  it.each(SHOULDER_IDS)("%s is a closed, outward-wound solid including its relief", id => {
    const cap = shoulderCap(model, id);
    const points = cap.attributes.position;
    const index = cap.index!;
    const vertices = Array.from({ length: points.count }, (_, i) => new Vector3().fromBufferAttribute(points, i));
    const key = (point: Vector3) => point.toArray().map(axis => Math.round(axis * 1e5)).join("/");
    const edges = new Map<string, { count: number; direction: number }>();
    let volume = 0;
    for (let i = 0; i < index.count; i += 3) {
      const [a, b, c] = [0, 1, 2].map(j => vertices[index.getX(i + j)]);
      volume += a.dot(b.clone().cross(c)) / 6;
      for (const [from, to] of [[key(a), key(b)], [key(b), key(c)], [key(c), key(a)]]) {
        const forward = from < to;
        const edge = forward ? from + "|" + to : to + "|" + from;
        const prior = edges.get(edge) ?? { count: 0, direction: 0 };
        prior.count++;
        prior.direction += forward ? 1 : -1;
        edges.set(edge, prior);
      }
    }
    expect([...edges.values()].every(edge => edge.count === 2 && edge.direction === 0)).toBe(true);
    expect(volume).toBeGreaterThan(0.3);
  });

  it.each(SHOULDER_IDS)("%s moves toward the backed corner pocket", id => {
    const profile = shoulderProfiles[model];
    const { pivot, angle } = shoulderMount(model, id);
    const side = id === "L" ? -1 : 1;
    const cap = new Mesh(shoulderCap(model, id), material);
    cap.position.fromArray(pivot);
    const well = new Mesh(shoulderSeat(model, id), material);
    const x = side * (profile.outer - profile.outerRadius - 0.12);
    const y = profile.glyph[1];
    const sightline = new Raycaster(new Vector3(x, y, profile.rear - 1), rear);
    cap.updateMatrixWorld();
    const rest = sightline.intersectObject(cap)[0].point.z;
    cap.rotation.y = angle;
    cap.updateMatrixWorld();
    const pressed = sightline.intersectObject(cap)[0].point.z;
    // At the outside of the rear face the cap moves perceptibly, but the
    // front reaches neither the case wall nor the shelf beneath its travel.
    expect(pressed - rest).toBeGreaterThan(profile.travel * 0.5);
    expect(pressed - rest).toBeLessThan(profile.travel);
    const reverse = new Raycaster(new Vector3(x, y, profile.front + profile.travel + 0.031), rear.clone().negate());
    expect(reverse.intersectObject(cap)[0].point.z).toBeLessThan(profile.front + profile.travel + 0.015);
    expect(sightline.intersectObject(well)[0].point.z).toBeGreaterThan(profile.front + profile.travel);
  });
});

it.each(["dsi", "dsixl"] as const)("closes the outer edge of the %s shoulder pocket", model => {
  const { outer, front, travel, bottom, top } = shoulderProfiles[model];
  const well = new Mesh(shoulderSeat(model, "R"), material);
  const origin = new Vector3(outer - 0.010, (top + bottom) / 2, front + travel + 0.004);
  const grazing = new Raycaster(origin, new Vector3(-0.52, 0, 1).normalize());
  expect(grazing.intersectObject(well)[0].point.z).toBeCloseTo(front + travel + 0.036);
});

it("shades the socket floor from outside and its bore from within using front faces", () => {
  const shape = roundedRectShape(1, 0.30, 0.06);
  const socket = new Mesh(recessedOpening(shape, 0.18), material);
  const headOn = new Raycaster(new Vector3(0, 0, 1), rear.clone().negate());
  const floor = headOn.intersectObject(socket)[0];
  expect(floor.point.z).toBeCloseTo(-0.18);
  expect(floor.face?.normal.z).toBeCloseTo(1);
  const fromInside = new Raycaster(new Vector3(0, 0, -0.10), new Vector3(0, 1, 0));
  expect(fromInside.intersectObject(socket)[0].face?.normal.y).toBeCloseTo(-1);
});
