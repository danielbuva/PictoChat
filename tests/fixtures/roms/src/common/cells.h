// SPDX-License-Identifier: Zlib
// SPDX-FileCopyrightText: 2026 PictoChat contributors
//
// Drawing helpers for 256x192 16bpp bitmap backgrounds. The "cell" layout is
// machine-readable: the benchmark harness samples the centre of each 16x16
// cell to decode values (see tests/fixtures/roms/LAYOUT.md).
#ifndef PCT_CELLS_H
#define PCT_CELLS_H

#include <nds.h>

#define PCT_W 256
#define PCT_H 192
#define CELL 16

#define C_BLACK (RGB15(0, 0, 0) | BIT(15))
#define C_WHITE (RGB15(31, 31, 31) | BIT(15))
#define C_RED (RGB15(31, 0, 0) | BIT(15))
#define C_GREEN (RGB15(0, 31, 0) | BIT(15))
#define C_BLUE (RGB15(0, 0, 31) | BIT(15))
#define C_YELLOW (RGB15(31, 31, 0) | BIT(15))
#define C_CYAN (RGB15(0, 31, 31) | BIT(15))
#define C_MAGENTA (RGB15(31, 0, 31) | BIT(15))
#define C_DARK (RGB15(4, 4, 4) | BIT(15))
#define C_GREY (RGB15(12, 12, 12) | BIT(15))

static inline void fill_rect(u16 *fb, int x, int y, int w, int h, u16 c)
{
    for (int j = y; j < y + h; j++)
    {
        if (j < 0 || j >= PCT_H)
            continue;
        u16 *row = fb + j * PCT_W;
        for (int i = x; i < x + w; i++)
            if (i >= 0 && i < PCT_W)
                row[i] = c;
    }
}

// `bits` cells, MSB first, starting at cell column `col0` of cell row `row`.
// A set bit is white, a clear bit black, with a 1 px grey frame so humans
// can count cells.
static inline void draw_bits(u16 *fb, int col0, int row, u32 value, int bits)
{
    for (int b = 0; b < bits; b++)
    {
        int x = (col0 + b) * CELL, y = row * CELL;
        u32 on = (value >> (bits - 1 - b)) & 1;
        fill_rect(fb, x, y, CELL, CELL, C_GREY);
        fill_rect(fb, x + 1, y + 1, CELL - 2, CELL - 2, on ? C_WHITE : C_BLACK);
    }
}

// 3x5 hex digit font, one u16 per glyph (row-major, 3 bits per row).
static const u16 HEX_FONT[16] = {
    0x7B6F, 0x2C97, 0x73E7, 0x73CF, 0x5BC9, 0x79CF, 0x79EF, 0x7249,
    0x7BEF, 0x7BCF, 0x7BED, 0x6BAE, 0x7927, 0x6B6E, 0x79E7, 0x79E4,
};

static inline void draw_hex(u16 *fb, int x, int y, u32 value, int digits, int scale, u16 fg, u16 bg)
{
    for (int d = 0; d < digits; d++)
    {
        u16 g = HEX_FONT[(value >> ((digits - 1 - d) * 4)) & 15];
        int gx = x + d * 4 * scale;
        fill_rect(fb, gx, y, 4 * scale, 6 * scale, bg);
        for (int r = 0; r < 5; r++)
            for (int c = 0; c < 3; c++)
                if (g & (1 << (14 - (r * 3 + c))))
                    fill_rect(fb, gx + c * scale, y + r * scale, scale, scale, fg);
    }
}

#endif
