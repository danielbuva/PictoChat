# Test ROM screen layout (machine-readable)

Both fixtures draw values as **bit cells**: 16×16 px squares, most significant
bit first, white (on) / black (off) with a 1 px grey frame. Sample the centre
pixel of a cell (`x = col*16 + 8`, `y = row*16 + 8`); "on" = brightest channel
> 128. Decoder: `client/src/emu/lab/bench.ts` (`decode`, `cellIsGreen`).

## dual-screen-input

Top screen (main engine, 16bpp bitmap):

| Rows (px) | Content |
| --- | --- |
| 0–95 | 8 colour bars, 32 px each: white, yellow, cyan, green, magenta, red, blue, black |
| 96–127 | grey ramp, 32 steps of 8 px (level = x/8, 0..31 in RGB15) |
| cell row 8 (128–143) | **frame counter**: VBlank IRQ count, low 16 bits, 16 cells |
| cell row 9 (144–159) | red marker at cell `frame % 16` (motion) |
| 164–187 | frame counter in hex (8 digits, human readable) |

Bottom screen (sub engine, 16bpp bitmap):

| Cell row | Cells | Content |
| --- | --- | --- |
| 0 | 0–11 | buttons in KEYINPUT order A, B, SELECT, START, RIGHT, LEFT, UP, DOWN, R, L, X, Y — **green** while held, dark otherwise |
| 0 | 12, 13 | touch down, lid closed (green when set) |
| 1 | 0–7 / 8–15 | touch X / touch Y (8 bits each; 0 when not touching) |
| 2 | 0–15 | **save counter** (16 bits) |
| 3 | 0 | save found at boot: green = valid save loaded, blue = blank, red = corrupt |
| 3 | 1 | last save write verified: green ok, red failed, dark none yet |
| 3 | 8–15 | number of writes this session |
| below | | checkerboard with a red crosshair + black dot at the touch point; hex readouts of touch X/Y and the counter |

Behaviour: a steady 440 Hz square tone (PSG, 50 % duty, volume 48/127,
centred) plays from boot. Each **A press** increments the save counter and
writes `"PCT1"` + counter (u32 LE) to card EEPROM offset 0 (64 Kbit EEPROM,
2-byte addressing, transactions released on the last byte like retail games),
then reads it back to verify. The header's game code is `PCTA` (not `####`) so
cores treat it as a retail-style card with save memory.

Input→display: keys are sampled right after VBlank N and the frame showing
them is copied to VRAM at VBlank N+1, so the fixture itself adds 1–2 frames;
a core adds whatever it buffers on top.

## stress-3d

Top screen: 18×18 grid of rotating textured, lit cubes (1944 quads submitted,
~900–1000 visible after back-face culling; the DS limit is 2048 polygons per
frame), 4 RGB 64×64 textures, two lights, fog, edge marking, anti-aliasing,
four overlapping screen-sized translucent quads (fill rate), a scrolling tiled
BG layer and 64 sprites above the 3D layer.

Bottom screen: cell row 0 = frame counter (16 bits), cell row 1 = polygon RAM
count of the last submitted frame; below, a scrolling 16bpp bitmap and 128
moving sprites. Game code `PCTB`.
