import { CanvasTexture, NearestFilter, SRGBColorSpace } from "three";
import { drawText, FONT_HEIGHT } from "../../screens/font";
import { fitLabel } from "./labelLayout";

export const CARD_ATLAS_SIZE = 256;
export const LABEL_RECT = { x: 8, y: 8, width: 240, height: 184 };

function drawArtwork(g: CanvasRenderingContext2D, artwork: ImageBitmap) {
  const width = 216;
  const height = 104;
  const scale = Math.max(width / artwork.width, height / artwork.height);
  const cropW = width / scale;
  const cropH = height / scale;
  g.drawImage(artwork, (artwork.width - cropW) / 2, (artwork.height - cropH) / 2, cropW, cropH, 12, 25, width, height);
}

export function createCardTexture(label: string, labelColor: string, artwork?: ImageBitmap) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = CARD_ATLAS_SIZE;
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#efece3";
  g.fillRect(0, 0, 256, 200);

  const hasArtwork = !!artwork?.width && artwork.height > 0;
  g.save();
  g.translate(LABEL_RECT.x, LABEL_RECT.y);
  g.fillStyle = /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(labelColor) ? labelColor : "#68798b";
  g.fillRect(0, 0, LABEL_RECT.width, 15);
  g.strokeStyle = "#b4afa4";
  g.strokeRect(0.5, 0.5, LABEL_RECT.width - 1, LABEL_RECT.height - 1);
  if (hasArtwork) drawArtwork(g, artwork);

  const textTop = hasArtwork ? 135 : 26;
  const textHeight = LABEL_RECT.height - textTop - 9;
  const { lines, scale } = fitLabel(label, LABEL_RECT.width - 24, textHeight, hasArtwork ? 2 : 3);
  const y = textTop + Math.floor((textHeight - lines.length * FONT_HEIGHT * scale) / 2);
  g.translate(12, y);
  g.scale(scale, scale);
  lines.forEach((line, i) => drawText(g, line, 0, i * FONT_HEIGHT, "#26282b"));
  g.restore();

  // Atlas swatches keep the plastic, contacts, and per-card label on one mesh.
  const plastic = g.createImageData(128, 56);
  let seed = 59;
  for (let i = 0; i < plastic.data.length; i += 4) {
    seed = (seed * 16807) % 2147483647;
    const grain = Math.round(seed / 2147483647 * 9);
    plastic.data[i] = 61 + grain;
    plastic.data[i + 1] = 63 + grain;
    plastic.data[i + 2] = 67 + grain;
    plastic.data[i + 3] = 255;
  }
  g.putImageData(plastic, 0, 200);
  g.fillStyle = "#2d3034";
  g.fillRect(128, 200, 64, 56);
  const metal = g.createLinearGradient(0, 202, 0, 255);
  metal.addColorStop(0, "#9b7543");
  metal.addColorStop(0.5, "#c6a66b");
  metal.addColorStop(1, "#ac874c");
  g.fillStyle = metal;
  g.fillRect(192, 200, 64, 56);

  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.magFilter = NearestFilter;
  return texture;
}
