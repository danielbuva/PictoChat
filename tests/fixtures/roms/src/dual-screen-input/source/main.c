// SPDX-License-Identifier: Zlib
// SPDX-FileCopyrightText: 2026 PictoChat contributors
//
// dual-screen-input: deterministic test patterns on both screens, an
// emulated-frame counter, input/touch echo, a steady 440 Hz tone and an
// EEPROM save counter that increments each time A is pressed.
//
// Every value the harness needs is drawn as 16x16 "bit cells" so it can be
// decoded from pixels alone. The layout is documented in ../../LAYOUT.md.

#include <nds.h>
#include <string.h>

#include "../../common/cells.h"

#define SAVE_MAGIC 0x31544350u // "PCT1" little-endian
// 64 Kbit EEPROM with 2-byte addressing (melonDS's default for unknown carts).

static u16 top_buf[PCT_W * PCT_H] __attribute__((aligned(32)));
static u16 bot_buf[PCT_W * PCT_H] __attribute__((aligned(32)));
static u16 top_static[PCT_W * PCT_H] __attribute__((aligned(32)));
static u16 bot_static[PCT_W * PCT_H] __attribute__((aligned(32)));

static volatile u32 vblanks = 0;
static void on_vblank(void) { vblanks++; }

static u32 save_counter = 0;
static int boot_state = 0;   // 0 none found, 1 loaded, 2 corrupt
static int write_state = 0;  // 0 none yet, 1 verified, 2 failed
static u32 writes = 0;

// Card SPI EEPROM access, written out by hand (instead of libnds'
// cardReadEeprom/cardWriteEeprom) so chip select is released on the last
// byte of every transaction, as retail games do. Emulators that detect the
// save type from the command stream (DeSmuME) rely on that.
static void spi_begin(void)
{
    REG_AUXSPICNT = CARD_ENABLE | CARD_SPI_ENABLE | CARD_SPI_HOLD | CARD_SPI_BAUD_4MHz;
}

static u8 spi_xfer(u8 value, int last)
{
    if (last)
        REG_AUXSPICNT = CARD_ENABLE | CARD_SPI_ENABLE | CARD_SPI_BAUD_4MHz;
    REG_AUXSPIDATA = value;
    eepromWaitBusy();
    return REG_AUXSPIDATA;
}

static void eeprom_read(u16 addr, u8 *buf, int len)
{
    spi_begin();
    spi_xfer(SPI_EEPROM_READ, 0);
    spi_xfer(addr >> 8, 0);
    spi_xfer(addr & 0xFF, 0);
    for (int i = 0; i < len; i++)
        buf[i] = spi_xfer(0, i == len - 1);
}

static void eeprom_write(u16 addr, const u8 *buf, int len) // len <= 32, one page
{
    spi_begin();
    spi_xfer(SPI_EEPROM_WREN, 1);
    spi_begin();
    spi_xfer(SPI_EEPROM_PP, 0);
    spi_xfer(addr >> 8, 0);
    spi_xfer(addr & 0xFF, 0);
    for (int i = 0; i < len; i++)
        spi_xfer(buf[i], i == len - 1);
    u8 status;
    int guard = 100000;
    do
    {
        spi_begin();
        spi_xfer(SPI_EEPROM_RDSR, 0);
        status = spi_xfer(0, 1);
    } while ((status & 1) && --guard);
}

static void save_read(void)
{
    u8 buf[8];
    sysSetCardOwner(BUS_OWNER_ARM9);
    eeprom_read(0, buf, sizeof buf);
    u32 magic, value;
    memcpy(&magic, buf, 4);
    memcpy(&value, buf + 4, 4);
    if (magic == SAVE_MAGIC)
    {
        save_counter = value;
        boot_state = 1;
    }
    else if (magic == 0xFFFFFFFFu || magic == 0)
    {
        boot_state = 0;
    }
    else
    {
        boot_state = 2;
    }
}

static void save_write(void)
{
    u8 buf[8], check[8];
    u32 magic = SAVE_MAGIC;
    memcpy(buf, &magic, 4);
    memcpy(buf + 4, &save_counter, 4);
    sysSetCardOwner(BUS_OWNER_ARM9);
    eeprom_write(0, buf, sizeof buf);
    eeprom_read(0, check, sizeof check);
    write_state = memcmp(buf, check, sizeof buf) == 0 ? 1 : 2;
    writes++;
}

static void build_static(void)
{
    // Top: 8 colour bars (rows 0..95), a 32-step grey ramp (rows 96..127).
    static const u16 bars[8] = {C_WHITE, C_YELLOW, C_CYAN, C_GREEN, C_MAGENTA, C_RED, C_BLUE, C_BLACK};
    for (int i = 0; i < 8; i++)
        fill_rect(top_static, i * 32, 0, 32, 96, bars[i]);
    for (int i = 0; i < 32; i++)
        fill_rect(top_static, i * 8, 96, 8, 32, RGB15(i, i, i) | BIT(15));
    fill_rect(top_static, 0, 128, PCT_W, 64, C_DARK);

    // Bottom: 8x8 checkerboard.
    for (int y = 0; y < PCT_H; y++)
        for (int x = 0; x < PCT_W; x++)
            bot_static[y * PCT_W + x] = (((x >> 3) ^ (y >> 3)) & 1) ? (RGB15(20, 20, 22) | BIT(15)) : (RGB15(26, 26, 28) | BIT(15));
    fill_rect(bot_static, 0, 0, PCT_W, 4 * CELL, C_BLACK);
}

static void draw(u32 frame, u32 keys, int touching, int tx, int ty)
{
    memcpy(top_buf, top_static, sizeof top_buf);
    memcpy(bot_buf, bot_static, sizeof bot_buf);

    // Top cell row 8: 16-bit frame counter. Row 9: marker at cell frame%16.
    draw_bits(top_buf, 0, 8, frame & 0xFFFF, 16);
    fill_rect(top_buf, (frame & 15) * CELL, 9 * CELL, CELL, CELL, C_RED);
    draw_hex(top_buf, 8, 164, frame, 8, 4, C_WHITE, C_DARK);

    // Bottom cell row 0: buttons A B SEL START R L U D R L X Y, touch, lid.
    for (int b = 0; b < 14; b++)
    {
        u32 on = keys & (1u << b);
        fill_rect(bot_buf, b * CELL, 0, CELL, CELL, C_GREY);
        fill_rect(bot_buf, b * CELL + 1, 1, CELL - 2, CELL - 2, on ? C_GREEN : C_DARK);
    }
    // Row 1: touch x (8 bits) and y (8 bits). Row 2: save counter (16 bits).
    draw_bits(bot_buf, 0, 1, touching ? (u32)tx : 0, 8);
    draw_bits(bot_buf, 8, 1, touching ? (u32)ty : 0, 8);
    draw_bits(bot_buf, 0, 2, save_counter & 0xFFFF, 16);
    // Row 3: boot load state, last write state, write count.
    static const u16 boot_col[3] = {C_BLUE, C_GREEN, C_RED};
    static const u16 write_col[3] = {C_DARK, C_GREEN, C_RED};
    fill_rect(bot_buf, 0, 3 * CELL, CELL, CELL, boot_col[boot_state]);
    fill_rect(bot_buf, CELL, 3 * CELL, CELL, CELL, write_col[write_state]);
    draw_bits(bot_buf, 8, 3, writes & 0xFF, 8);

    if (touching)
    {
        fill_rect(bot_buf, 0, ty, PCT_W, 1, C_RED);
        fill_rect(bot_buf, tx, 4 * CELL, 1, PCT_H - 4 * CELL, C_RED);
        fill_rect(bot_buf, tx - 3, ty - 3, 7, 7, C_BLACK);
    }
    draw_hex(bot_buf, 8, 168, touching ? (u32)tx : 0, 2, 3, C_BLACK, C_WHITE);
    draw_hex(bot_buf, 40, 168, touching ? (u32)ty : 0, 2, 3, C_BLACK, C_WHITE);
    draw_hex(bot_buf, 200, 168, save_counter & 0xFFFF, 4, 3, C_BLACK, C_WHITE);
}

int main(void)
{
    videoSetMode(MODE_5_2D);
    videoSetModeSub(MODE_5_2D);
    vramSetBankA(VRAM_A_MAIN_BG);
    vramSetBankC(VRAM_C_SUB_BG);
    int bg_top = bgInit(3, BgType_Bmp16, BgSize_B16_256x256, 0, 0);
    int bg_bot = bgInitSub(3, BgType_Bmp16, BgSize_B16_256x256, 0, 0);
    u16 *vram_top = bgGetGfxPtr(bg_top);
    u16 *vram_bot = bgGetGfxPtr(bg_bot);
    lcdMainOnTop();

    irqSet(IRQ_VBLANK, on_vblank);
    irqEnable(IRQ_VBLANK);

    soundEnable();
    soundPlayPSG(DutyCycle_50, 440, 48, 64);

    build_static();
    save_read();

    // Rows 0..127 of the top screen never change: copy them once.
    draw(0, 0, 0, 0, 0);
    DC_FlushRange(top_buf, sizeof top_buf);
    dmaCopyWords(3, top_buf, vram_top, sizeof top_buf);

    const u32 row = PCT_W * 2; // bytes per row
    while (1)
    {
        // Present the frame built during the previous frame. Copy the echo
        // rows first so they land inside vblank, then the top counter rows,
        // then the rest of the bottom screen (still ahead of the beam).
        swiWaitForVBlank();
        dmaCopyWords(3, bot_buf, vram_bot, 64 * row);
        dmaCopyWords(3, top_buf + 128 * PCT_W, vram_top + 128 * PCT_W, 64 * row);
        dmaCopyWords(3, bot_buf + 64 * PCT_W, vram_bot + 64 * PCT_W, 128 * row);

        scanKeys();
        u32 held = keysHeld();
        u32 down = keysDown();
        touchPosition tp = {0};
        int touching = (held & KEY_TOUCH) != 0;
        if (touching)
            touchRead(&tp);

        if (down & KEY_A)
        {
            save_counter++;
            save_write();
        }

        draw(vblanks, held, touching, tp.px, tp.py);
        DC_FlushRange(top_buf, sizeof top_buf);
        DC_FlushRange(bot_buf, sizeof bot_buf);
    }
}
