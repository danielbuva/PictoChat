import { FONT_HEIGHT, measure } from "../../screens/font";

const ELLIPSIS = "...";

function wrap(text: string, width: number) {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const joined = line ? `${line} ${word}` : word;
    if (measure(joined) <= width) {
      line = joined;
      continue;
    }
    if (line) lines.push(line);
    line = "";
    for (const glyph of word) {
      if (measure(glyph) > width) return null;
      if (measure(line + glyph) > width) {
        lines.push(line);
        line = "";
      }
      line += glyph;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** Pick the largest integer pixel scale that fits, then truncate at the smallest scale. */
export function fitLabel(text: string, width: number, height: number, maxLines: number, maxScale = 3) {
  const title = text.normalize("NFC").trim().replace(/\s+/gu, " ");
  let lines: string[] = [];
  for (let scale = Math.floor(maxScale); scale >= 1; scale--) {
    const availableLines = Math.min(Math.floor(maxLines), Math.floor(height / (FONT_HEIGHT * scale)));
    if (availableLines <= 0) continue;
    const wrapped = wrap(title, width / scale);
    if (wrapped && wrapped.length <= availableLines) return { lines: wrapped, scale };
    if (scale === 1 && measure(ELLIPSIS) <= width) {
      lines = wrapped?.slice(0, availableLines) ?? [""];
      let last = Array.from(lines[lines.length - 1]);
      while (measure(last.join("") + ELLIPSIS) > width) last.pop();
      lines[lines.length - 1] = last.join("").trimEnd() + ELLIPSIS;
    }
  }
  return { lines, scale: 1 };
}
