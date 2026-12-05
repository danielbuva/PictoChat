import { BoxGeometry, Group, Mesh, Raycaster, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { stylusHitExposed } from "../../../client/src/hardware/stylusPointer";

function rightSide() {
  const body = new Group();
  const side = new Group();
  const stylus = new Group();
  const geometry = new BoxGeometry(1, 1, 0.2);
  const grip = new Mesh(geometry);
  const silo = new Mesh(geometry);
  const power = new Mesh(geometry);
  const shell = new Mesh(geometry);
  grip.position.z = silo.position.z = 1;
  shell.position.set(2, 0, 0.5);
  power.userData.control = "power";
  silo.visible = false;
  body.add(side, shell);
  side.add(stylus, silo, power);
  stylus.add(grip);
  const ray = new Raycaster(new Vector3(0, 0, 5), new Vector3(0, 0, -1));
  return { body, side, grip, silo, shell, stylus, power, exposed: (hit: Mesh) => {
    body.updateMatrixWorld(true);
    const hits = ray.intersectObject(body, true);
    return stylusHitExposed(hits, hits.find(({ object }) => object === hit)!.distance, side, stylus, silo);
  } };
}

describe("sidewall stylus selection", () => {
  it("lets an exposed sibling power switch win through either the grip or the empty silo target", () => {
    const { grip, silo, exposed } = rightSide();
    expect(exposed(grip)).toBe(false);
    grip.visible = false;
    silo.visible = true;
    expect(exposed(silo)).toBe(false);
  });

  it("keeps an unobstructed stylus usable when the power switch is hidden, misses the ray, or is on another face", () => {
    const { body, grip, power, shell, exposed } = rightSide();
    power.visible = false;
    expect(exposed(grip)).toBe(true);
    power.visible = true;
    power.position.x = 2;
    expect(exposed(grip)).toBe(true);
    power.position.x = 0;
    shell.position.x = 0;
    expect(exposed(grip)).toBe(true);
    shell.position.z = 2;
    expect(exposed(grip)).toBe(false);
    shell.position.x = 2;
    body.add(power);
    expect(exposed(grip)).toBe(true);
  });
});
