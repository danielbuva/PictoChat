import { BufferAttribute, Vector3 } from "three";
import { expect, it } from "vitest";
import { LoopGeometry } from "../../../client/src/hardware/accessories/LoopGeometry";
import { Cord } from "../../../client/src/hardware/accessories/physics";

it("leaves settled wrist strap buffers clean and rebuilds when the pose moves", () => {
  const anchor = new Vector3(0, 1.5, 0);
  const outward = new Vector3(0, 0, -1);
  const cord = new Cord(11, 0.59, 0.07);
  const geometry = new LoopGeometry("blue", cord.links);
  const versions = () => ["position", "normal"].map((attribute) => (geometry.getAttribute(attribute) as BufferAttribute).version);
  cord.reset(anchor, outward, 0, []);
  for (let i = 0; i < 300; i++) {
    cord.advance(1 / 60, anchor, 0, []);
    geometry.update(cord.points, outward, 0, []);
  }
  const settled = versions();
  for (let i = 0; i < 60; i++) {
    cord.advance(1 / 60, anchor, 0, []);
    geometry.update(cord.points, outward, 0, []);
  }
  expect(versions()).toEqual(settled);

  anchor.x += 0.5;
  cord.advance(1 / 60, anchor, 0, []);
  geometry.update(cord.points, outward, 0, []);
  expect(versions()).toEqual(settled.map((version) => version + 1));
  geometry.update(cord.points, outward, 0, [], true); // The lid can move against a stationary cord.
  expect(versions()).toEqual(settled.map((version) => version + 2));
  geometry.dispose();
});
