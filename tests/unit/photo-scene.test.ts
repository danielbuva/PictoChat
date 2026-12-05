import { describe, expect, it } from "vitest";
import { Group, Mesh, MeshBasicMaterial, Scene, Texture } from "three";
import type { PhotoSource } from "../../client/src/photography/source";
import { buildPhotoScene } from "../../client/src/photography/studio";

describe("photography source", () => {
  function fixture() {
    const world = new Scene(), body = new Group();
    const lcd = [new Texture(), new Texture()] as const;
    const materials = lcd.map((map) => new MeshBasicMaterial({ map }));
    const top = new Mesh(undefined, materials[0]); top.name = "Top LCD";
    const bottom = new Mesh(undefined, [materials[1], new MeshBasicMaterial()]); bottom.name = "Touch LCD";
    const card = new Mesh(undefined, new MeshBasicMaterial({ map: new Texture() })); card.name = "Imported art";
    body.add(top, bottom); world.add(body, card);
    return { body, top, bottom, card, materials, source: { console: body, lcd, environment: null } as PhotoSource };
  }
  it("clones only hardware, masks both screen maps and leaves live materials intact", () => {
    const f = fixture();
    const photo = buildPhotoScene(f.source);
    expect(photo.scene.getObjectByName("Imported art")).toBeUndefined();
    const top = photo.scene.getObjectByName("Top LCD") as typeof f.top;
    const bottom = photo.scene.getObjectByName("Touch LCD") as typeof f.bottom;
    expect(top.material.map).toBe(null);
    expect(bottom.material[0]).toBe(top.material);
    expect(f.top.material.map).toBe(f.source.lcd[0]);
    expect(f.bottom.material[0].map).toBe(f.source.lcd[1]);
    photo.dispose();
    expect(f.body.children).toEqual([f.top, f.bottom]);
  });
  it("declines capture when it cannot identify both LCDs", () => {
    const f = fixture(); f.bottom.removeFromParent();
    expect(() => buildPhotoScene(f.source)).toThrow("still loading");
  });
});
