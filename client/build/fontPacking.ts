import { fileURLToPath } from "node:url";
import ts from "typescript";
import { normalizePath, type Plugin } from "vite";
import { PACKED_FONT_MAX_WIDTH, PACKED_FONT_ROW_OFFSET } from "../src/screens/font.ts";

const fontPath = normalizePath(fileURLToPath(new URL("../src/screens/font.ts", import.meta.url)));
const tables = ["DEFS", "KANA"];

function packRows(rows: string[]): string | undefined {
  const width = rows[0].length;
  // An irregular row can have its own centering. Keep its exact width.
  if (width > PACKED_FONT_MAX_WIDTH || rows.some((row) => row.length !== width)) return;
  let result = String.fromCharCode(PACKED_FONT_ROW_OFFSET + width);
  for (const row of rows) {
    let mask = 0;
    for (let x = 0; x < width; x++) if (row[x] === "#") mask |= 1 << x;
    result += String.fromCharCode(PACKED_FONT_ROW_OFFSET + mask);
  }
  return result;
}

export function packScreenFontSource(source: string): string {
  const file = ts.createSourceFile("font.ts", source, ts.ScriptTarget.Latest, true);
  const declarations = file.statements.flatMap((node) => ts.isVariableStatement(node) ? [...node.declarationList.declarations] : []);
  const edits: { start: number; end: number; value: string }[] = [];
  for (const name of tables) {
    const matches = declarations.filter(({ name: key }) => ts.isIdentifier(key) && key.text === name);
    const table = matches[0]?.initializer;
    if (matches.length !== 1 || !table || !ts.isObjectLiteralExpression(table) || !table.properties.length) {
      throw new Error(`Expected the ${name} glyph table in screens/font.ts.`);
    }
    for (const entry of table.properties) {
      const tuple = ts.isPropertyAssignment(entry) ? entry.initializer : undefined;
      if (!tuple || !ts.isArrayLiteralExpression(tuple) || tuple.elements.length !== 2 || !ts.isNumericLiteral(tuple.elements[0])) {
        throw new Error(`Expected a glyph tuple in ${name} in screens/font.ts.`);
      }
      const art = tuple.elements[1];
      if (!ts.isStringLiteral(art) || !/^[.#]+(?:\/[.#]+)*$/.test(art.text)) {
        throw new Error(`Invalid pixel rows for ${entry.name?.getText(file)} in screens/font.ts.`);
      }
      const value = packRows(art.text.split("/"));
      if (value !== undefined) edits.push({ start: art.getStart(file), end: art.end, value: JSON.stringify(value) });
    }
  }
  for (const { start, end, value } of edits.sort((a, b) => b.start - a.start)) {
    source = source.slice(0, start) + value + source.slice(end);
  }
  return source;
}

export function packScreenFont(): Plugin {
  return {
    name: "pack-screen-font",
    apply: "build",
    enforce: "pre",
    transform(source, id) {
      if (id === fontPath) return { code: packScreenFontSource(source), map: null };
    },
  };
}
