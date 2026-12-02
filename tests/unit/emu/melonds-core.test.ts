// Runs the shipped melonDS WebAssembly core in Node on our homebrew fixture:
// boots without BIOS/firmware, both screens render the expected patterns,
// input and touch reach the game, audio is produced, and the EEPROM save
// round-trips through a fresh core.
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { PcCore, type PcModule } from "../../../client/src/emu/abi";
import { KEY } from "../../../client/src/emu/types";

const coreDir = fileURLToPath(new URL("../../../client/public/cores/melonds/", import.meta.url));
const romPath = fileURLToPath(new URL("../../fixtures/roms/dist/dual-screen-input.nds", import.meta.url));
const available = existsSync(`${coreDir}melonds.mjs`) && existsSync(romPath);

async function makeCore() {
  const glue = (await import(/* @vite-ignore */ `${coreDir}melonds.mjs`)) as { default: (o: object) => Promise<PcModule> };
  const m = await glue.default({ locateFile: (f: string) => coreDir + f, print: () => {}, printErr: () => {} });
  return new PcCore(m, 48000);
}

const frame = new Uint8ClampedArray(256 * 384 * 4);
const px = (x: number, y: number) => frame.subarray((y * 256 + x) * 4, (y * 256 + x) * 4 + 4);
const on = (col: number, row: number, bottom: boolean) => Math.max(...px(col * 16 + 8, row * 16 + 8 + (bottom ? 192 : 0)).subarray(0, 3)) > 128;
const green = (col: number, row: number) => {
  const [r, g, b] = px(col * 16 + 8, 192 + row * 16 + 8);
  return g > 160 && r < 96 && b < 96;
};
const bits = (row: number, col0: number, n: number, bottom: boolean) => {
  let v = 0;
  for (let i = 0; i < n; i++) v = (v << 1) | (on(col0 + i, row, bottom) ? 1 : 0);
  return v;
};
function run(core: PcCore, n: number, keys = 0, touch?: { x: number; y: number }) {
  let audio = 0;
  for (let i = 0; i < n; i++) {
    core.setInput(keys, !!touch, touch?.x ?? 0, touch?.y ?? 0, false);
    core.runFrame(i === n - 1);
    audio += core.drainAudio().length / 2;
  }
  core.readFrame(frame);
  return audio;
}

describe.skipIf(!available)("melonDS core (Node, homebrew fixture)", () => {
  it("boots, renders both screens, echoes input, plays audio and round-trips the save", async () => {
    const rom = new Uint8Array(readFileSync(romPath));
    const core = await makeCore();
    core.load(rom, null);

    const audio = run(core, 120);
    // Top: white then yellow colour bars; frame counter advanced.
    // (melonDS expands 6-bit LCD colour, so full intensity reads 251.)
    const [wr, wg, wb] = px(16, 40);
    const [yr, yg, yb] = px(48, 40);
    expect(Math.min(wr, wg, wb)).toBeGreaterThan(240);
    expect(Math.min(yr, yg)).toBeGreaterThan(240);
    expect(yb).toBeLessThan(10);
    expect(bits(8, 0, 16, false)).toBeGreaterThan(100);
    // ~802 stereo frames per DS frame at 48 kHz.
    expect(audio / 120).toBeGreaterThan(790);
    expect(audio / 120).toBeLessThan(815);

    run(core, 6, KEY.X | KEY.RIGHT, { x: 100, y: 50 });
    expect(green(10, 0)).toBe(true); // X
    expect(green(4, 0)).toBe(true); // RIGHT
    expect(bits(1, 0, 8, true)).toBe(100);
    expect(bits(1, 8, 8, true)).toBe(50);

    for (let i = 0; i < 3; i++) {
      run(core, 4, KEY.A);
      run(core, 4);
    }
    expect(bits(2, 0, 16, true)).toBe(3);
    expect(core.takeSaveDirty()).toBe(true);
    const save = core.readSave()!;
    expect(Array.from(save.subarray(0, 8))).toEqual([0x50, 0x43, 0x54, 0x31, 3, 0, 0, 0]);

    const fresh = await makeCore();
    fresh.load(rom, save);
    run(fresh, 30);
    expect(bits(2, 0, 16, true)).toBe(3);
    expect(green(0, 3)).toBe(true); // "save loaded at boot"
  }, 30_000);
});
