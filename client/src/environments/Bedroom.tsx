import { Group, Mesh, MeshStandardMaterial, PlaneGeometry } from "three";
import { Props, surfaceTexture } from "./geometry";
import { Interior, type InteriorProps } from "./Interior";
export { lighting } from "./Interior";

function buildBedroom(low: boolean, anisotropy: number) {
  const room = new Group(); room.name = "Bedroom";
  const linen = surfaceTexture(low ? 128 : 256, anisotropy, ctx => {
    ctx.fillStyle = "#a4b5ca"; ctx.fillRect(0, 0, 256, 256);
    // Crossed dyed yarns and double stripes repeat at the edge of the weave.
    for (const [start, width, color] of [[0, 17, "#879fb7"], [20, 3, "#d8dbe0"], [108, 2, "#c4c7c7"], [121, 14, "#bbc3ca"], [140, 3, "#eff0e3"]] as const) {
      ctx.fillStyle = color; ctx.fillRect(start, 0, width, 256);
      ctx.globalAlpha = 0.65; ctx.fillRect(0, start, 256, width); ctx.globalAlpha = 1;
    }
    ctx.fillStyle = "rgba(248,243,224,.13)";
    for (let n = 0; n < 256; n += 4) { ctx.fillRect(n, 0, 1, 256); ctx.fillRect(0, n, 256, 0.7); }
  });
  linen.repeat.set(6, 5);
  const cloth = new PlaneGeometry(68, 57, low ? 24 : 60, low ? 20 : 48).rotateX(-Math.PI / 2);
  const pos = cloth.getAttribute("position");
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const outside = Math.min(1, Math.max(0, (Math.abs(x) - 10) / 5, (Math.abs(z) - 10) / 6));
    const ripple = 0.23 * Math.sin(x * 0.72 + z * 0.28) + 0.13 * Math.sin(z * 0.81 - x * 0.31);
    pos.setY(i, -0.03 + outside * (ripple - 0.41));
  }
  cloth.computeVertexNormals();
  const duvet = new Mesh(cloth, new MeshStandardMaterial({ map: linen, roughness: 1 }));
  room.add(duvet);
  const p = new Props(low);
  p.box([68, 3.4, 57], [0, -2.47, 0], "#879caf", undefined, 0.65);
  p.box([71, 14, 1.4], [0, 3.4, -27.4], "#ac8466", undefined, 0.30);
  p.box([90, 38, 1], [0, 15, -29], "#bac0b6");
  // Pillows sit beyond the open lid in normal and book orientations.
  for (const [x, z, yaw, color] of [[-14, -18.5, 0.20, "#e7dace"], [10.7, -20.5, -0.12, "#e0d3ba"]] as const) {
    p.cushion([9.7, 2.0, 5.1], [x, 1.16, z], color, yaw);
  }
  // A walnut bedside table and a shaded reading light sit just beyond the bedding.
  p.box([12, 1.2, 11], [37.7, 0.4, -13], "#846045", undefined, 0.32);
  p.cylinder(2.1, 2.25, 0.45, [37.2, 1.23, -13], "#91795a");
  p.cylinder(0.22, 0.22, 5.8, [37.2, 4.11, -13], "#b39868");
  p.cylinder(2.0, 3.2, 3.2, [37.2, 7.87, -13], "#e2c49e");
  room.add(p.finish());
  return room;
}
export default function Bedroom(props: InteriorProps) { return <Interior {...props} build={buildBedroom} />; }
