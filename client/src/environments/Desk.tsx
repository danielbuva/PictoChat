import { BoxGeometry, Group, Mesh, MeshStandardMaterial } from "three";
import { Props, surfaceTexture } from "./geometry";
import { Interior, type InteriorProps } from "./Interior";
export { lighting } from "./Interior";

function buildDesk(low: boolean, anisotropy: number) {
  const room = new Group();
  room.name = "Writing desk";
  const wood = surfaceTexture(low ? 128 : 256, anisotropy, ctx => {
    ctx.fillStyle = "#bc8860";
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 84; i++) {
      const y = i * 3.13;
      ctx.strokeStyle = i % 4 ? "rgba(85,53,34,.15)" : "rgba(255,222,176,.35)";
      ctx.lineWidth = i % 3 ? 0.6 : 1.1;
      ctx.beginPath();
      for (let x = 0; x <= 256; x += 4) {
        const phase = x * Math.PI / 128;
        const grain = y + Math.sin(phase + i * 0.38) * 1.2 + Math.sin(phase * 2 - i * 0.2) * 0.6;
        if (!x) ctx.moveTo(x, grain); else ctx.lineTo(x, grain);
      }
      ctx.stroke();
    }
    ctx.fillStyle = "rgba(78,48,32,.24)"; ctx.fillRect(0, 255, 256, 1);
  });
  wood.repeat.set(4, 8);
  const surface = new Mesh(new BoxGeometry(72, 1.6, 52), new MeshStandardMaterial({ map: wood, roughness: 0.84 }));
  surface.position.y = -0.81;
  room.add(surface);
  const p = new Props(low);
  p.box([78, 32, 0.8], [0, 14, -26], "#bdc8bd");
  // A cloth-bound notebook, with a ruled first page and two projecting page flags.
  const book = new Group(), paper = new Props(low);
  paper.box([7.4, 0.54, 10.4], [0, 0.28, 0], "#284d56", undefined, 0.12);
  paper.box([7.12, 0.34, 10.05], [0.03, 0.55, 0], "#eee6d1", undefined, 0.08);
  paper.box([6.96, 0.06, 9.94], [0.10, 0.74, 0], "#f8efd9");
  for (let z = -3.9; z < 4.3; z += 0.57) paper.box([5.86, 0.01, 0.018], [0.22, 0.776, z], "#b5bfb2");
  paper.box([0.035, 0.015, 9.1], [-2.23, 0.778, 0], "#d5a095");
  paper.box([0.74, 0.04, 1.37], [3.58, 0.60, -2.8], "#dd9465");
  paper.box([0.65, 0.04, 1.22], [3.55, 0.56, -1.1], "#84a5a1");
  book.add(paper.finish()); book.position.set(-13.6, 0, -2.8); book.rotation.y = 0.23; room.add(book);
  // The coffee surface and lip sit inside the same tapered stoneware body.
  const mugX = 11.4, mugZ = -4.2, ceramic = "#71948a";
  p.cylinder(2.16, 1.69, 3.92, [mugX, 1.97, mugZ], ceramic);
  p.cylinder(1.96, 1.96, 0.04, [mugX, 3.95, mugZ], "#422d26");
  p.ring(2.06, 0.105, [mugX, 3.96, mugZ], "#b5c7ae", [Math.PI / 2, 0, 0]);
  p.ring(1.02, 0.21, [mugX + 2.18, 2.13, mugZ], ceramic, [0, 0, -0.13], [1.1, 1.12, 1]);
  const pen = new Group(), pencil = new Props(low);
  pencil.cylinder(0.16, 0.16, 8.3, [0, 0, 0], "#dfad43");
  pencil.cylinder(0.16, 0.016, 0.62, [0, -4.45, 0], "#c5986f");
  pencil.cylinder(0.052, 0.006, 0.18, [0, -4.69, 0], "#35353a");
  pencil.cylinder(0.17, 0.17, 0.37, [0, 4.29, 0], "#9dabad");
  pencil.cylinder(0.16, 0.16, 0.31, [0, 4.60, 0], "#c88179");
  pen.add(pencil.finish()); pen.position.set(10.7, 0.19, 4.9); pen.rotation.set(Math.PI / 2, 0, -0.34); room.add(pen);
  room.add(p.finish());
  return room;
}
export default function Desk(props: InteriorProps) { return <Interior {...props} build={buildDesk} />; }
