import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import type { Group } from "three";
import { canvasTexture } from "../geometry";
import type { StickerId } from "./catalog";

const PAPER = "#fff3dc";
const INK = "#504357";

// Normalized positions viewed from the rear. The upper-right corner is left clear
// for the outer camera on DSi models.
const LAYOUT: Record<StickerId, [x: number, y: number, size: number, angle: number]> = {
  peach: [0.20, 0.36, 1.94, -0.20],
  sprout: [0.40, 0.73, 1.61, 0.14],
  orbit: [0.48, 0.32, 1.97, 0.14],
  cloud: [0.67, 0.39, 1.57, -0.16],
  spark: [0.18, 0.70, 1.50, 0.10],
  berry: [0.78, 0.67, 1.88, 0.15],
};

function ellipse(g: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, color: string, angle = 0) {
  g.beginPath();
  g.ellipse(x, y, rx, ry, angle, 0, Math.PI * 2);
  g.fillStyle = color;
  g.fill();
}

function paper(g: CanvasRenderingContext2D, color: string) {
  g.lineCap = "round";
  g.lineJoin = "round";
  g.strokeStyle = PAPER;
  g.lineWidth = 10;
  g.stroke();
  g.fillStyle = color;
  g.fill();
}

function glitter(g: CanvasRenderingContext2D, x: number, y: number, r: number) {
  g.beginPath();
  g.moveTo(x, y - r);
  g.quadraticCurveTo(x + 2, y - 2, x + r, y);
  g.quadraticCurveTo(x + 2, y + 2, x, y + r);
  g.quadraticCurveTo(x - 2, y + 2, x - r, y);
  g.quadraticCurveTo(x - 2, y - 2, x, y - r);
  paper(g, "#eab458");
}

function stamp(g: CanvasRenderingContext2D, id: StickerId) {
  switch (id) {
    case "peach":
      g.beginPath();
      g.ellipse(11, -24, 19, 8, -0.41, 0, Math.PI * 2);
      paper(g, "#80af8a");
      g.beginPath();
      g.moveTo(0, -13);
      g.bezierCurveTo(24, -31, 44, 4, 20, 23);
      g.bezierCurveTo(7, 32, -7, 36, -23, 22);
      g.bezierCurveTo(-46, 2, -25, -31, 0, -13);
      paper(g, "#ef9a88");
      g.beginPath();
      g.moveTo(-4, 20);
      g.quadraticCurveTo(11, 6, 2, -8);
      g.strokeStyle = "#ca6477";
      g.lineWidth = 3;
      g.stroke();
      ellipse(g, -15, -6, 7, 3, "#ffd1ae", -0.45);
      break;
    case "sprout":
      g.beginPath();
      g.ellipse(0, 0, 34, 35, 0, 0, Math.PI * 2);
      paper(g, "#c5dac0");
      g.beginPath();
      g.moveTo(0, 3);
      g.quadraticCurveTo(-10, -19, -24, -17);
      g.quadraticCurveTo(-25, -3, 0, 3);
      g.quadraticCurveTo(23, -4, 21, -22);
      g.quadraticCurveTo(2, -23, 0, 3);
      g.fillStyle = "#4e927d";
      g.fill();
      g.beginPath();
      g.moveTo(-16, 7);
      g.lineTo(16, 7);
      g.lineTo(11, 23);
      g.quadraticCurveTo(0, 30, -11, 23);
      g.closePath();
      g.fillStyle = "#df8a77";
      g.fill();
      ellipse(g, -7, 15, 2, 2, PAPER);
      ellipse(g, 7, 15, 2, 2, PAPER);
      break;
    case "orbit":
      g.save();
      g.rotate(-0.42);
      g.beginPath();
      g.ellipse(0, 0, 42, 12, 0, 0, Math.PI * 2);
      paper(g, "#edc46d");
      g.beginPath();
      g.ellipse(0, 0, 25, 25, 0, 0, Math.PI * 2);
      paper(g, "#ac91d0");
      ellipse(g, -8, -11, 8, 3, "#e0c5e3", -0.4);
      g.beginPath();
      g.ellipse(0, 0, 39, 10, 0, 0, Math.PI);
      g.strokeStyle = "#edc46d";
      g.lineWidth = 7;
      g.stroke();
      g.restore();
      break;
    case "cloud":
      g.beginPath();
      g.moveTo(-24, 17);
      g.bezierCurveTo(-45, 16, -45, -8, -23, -8);
      g.bezierCurveTo(-19, -32, 13, -34, 20, -11);
      g.bezierCurveTo(47, -13, 47, 17, 24, 17);
      g.closePath();
      paper(g, "#9fc6da");
      ellipse(g, -8, 4, 2.5, 3.5, INK);
      ellipse(g, 8, 4, 2.5, 3.5, INK);
      ellipse(g, -19, 8, 4, 2, "#f5b6b0");
      ellipse(g, 19, 8, 4, 2, "#f5b6b0");
      ellipse(g, -13, 31, 3, 6, "#719eb6", 0.5);
      ellipse(g, 13, 29, 3, 6, "#719eb6", 0.5);
      break;
    case "spark":
      glitter(g, -9, 5, 26);
      glitter(g, 26, -21, 11);
      glitter(g, 25, 19, 9);
      break;
    case "berry":
      g.beginPath();
      g.roundRect(-22, -36, 44, 72, 10);
      paper(g, "#bc9ccf");
      g.beginPath();
      g.roundRect(-22, -11, 44, 29, 5);
      g.fillStyle = "#f5c1be";
      g.fill();
      ellipse(g, 0, -32, 18, 4, "#ead9e3");
      ellipse(g, 0, -33, 6, 2, INK);
      ellipse(g, -4, 5, 8, 9, "#d96483", -0.3);
      ellipse(g, 6, 5, 8, 9, "#d96483", 0.3);
      ellipse(g, 2, -4, 5, 2.8, "#629b80", -0.3);
      break;
  }
}

export function ShellStickers({ ids, width, depth, height, angle, lid, lite }: {
  ids: readonly StickerId[];
  width: number;
  depth: number;
  height: number;
  angle: number;
  lid: RefObject<number>;
  lite: boolean;
}) {
  const hinge = useRef<Group>(null);
  const texture = useMemo(() => canvasTexture(768, 448, (g) => {
    g.scale(768 / width, 448 / depth);
    for (const id of ids) {
      const [x, y, size, rotation] = LAYOUT[id];
      g.save();
      g.translate(x * width, y * depth);
      g.rotate(rotation);
      g.scale(size / 100, size / 100);
      stamp(g, id);
      g.restore();
    }
  }), [ids, width, depth]);
  useEffect(() => () => texture.dispose(), [texture]);
  useFrame(() => {
    if (hinge.current) hinge.current.rotation.x = -angle * (lite ? lid.current : Math.min(1, lid.current));
  });
  return (
    <group ref={hinge}>
      <mesh position={[0, height + 0.004, depth / 2]} rotation={[-Math.PI / 2, 0, Math.PI]} receiveShadow raycast={() => null}>
        <planeGeometry args={[width, depth]} />
        <meshStandardMaterial map={texture} alphaTest={0.5} roughness={0.73} />
      </mesh>
    </group>
  );
}
