// SPDX-License-Identifier: Zlib
// SPDX-FileCopyrightText: 2026 PictoChat contributors
//
// stress-3d: approximates demanding gameplay. Top screen: ~1900 lit,
// textured, rotating quads (close to the DS limit of 2048 polygons/frame),
// four screen-filling translucent quads (fill rate), fog, edge marking and
// anti-aliasing, plus a scrolling tiled layer and 64 sprites over the 3D
// layer. Bottom screen: a scrolling 16bpp bitmap, 128 sprites and the
// frame counter / polygon count as bit cells (see ../../LAYOUT.md).

#include <nds.h>
#include <string.h>

#include "../../common/cells.h"

#define GRID 18      // 18 x 18 cubes x 6 faces = 1944 quads
#define TEX_SIZE 64

static volatile u32 vblanks = 0;
static void on_vblank(void) { vblanks++; }

static int textures[4];
static int polys_last = 0;

static void make_textures(void)
{
    static u16 tex[TEX_SIZE * TEX_SIZE];
    glGenTextures(4, textures);
    for (int t = 0; t < 4; t++)
    {
        for (int y = 0; y < TEX_SIZE; y++)
            for (int x = 0; x < TEX_SIZE; x++)
            {
                int v;
                switch (t)
                {
                case 0: v = ((x >> 3) ^ (y >> 3)) & 1 ? 31 : 8; tex[y * TEX_SIZE + x] = RGB15(v, v / 2, 4) | BIT(15); break;
                case 1: tex[y * TEX_SIZE + x] = RGB15(x / 2, y / 2, 31 - x / 2) | BIT(15); break;
                case 2: v = (x * x + y * y) & 31; tex[y * TEX_SIZE + x] = RGB15(4, v, 31 - v) | BIT(15); break;
                default: v = ((x + y) >> 2) & 1 ? 31 : 0; tex[y * TEX_SIZE + x] = RGB15(v, 31, v) | BIT(15); break;
                }
            }
        glBindTexture(0, textures[t]);
        glTexImage2D(0, 0, GL_RGB, TEX_SIZE, TEX_SIZE, 0,
                     TEXGEN_TEXCOORD | GL_TEXTURE_WRAP_S | GL_TEXTURE_WRAP_T, tex);
    }
}

static inline void face(u32 normal, v16 ax, v16 ay, v16 az, v16 bx, v16 by, v16 bz,
                        v16 cx, v16 cy, v16 cz, v16 dx, v16 dy, v16 dz)
{
    const t16 s = inttot16(TEX_SIZE);
    glNormal(normal);
    glTexCoord2t16(0, 0); glVertex3v16(ax, ay, az);
    glTexCoord2t16(s, 0); glVertex3v16(bx, by, bz);
    glTexCoord2t16(s, s); glVertex3v16(cx, cy, cz);
    glTexCoord2t16(0, s); glVertex3v16(dx, dy, dz);
}

static void cube(void)
{
    const v16 h = floattov16(0.24);
    glBegin(GL_QUADS);
    face(NORMAL_PACK(0, 0, 511), -h, -h, h, h, -h, h, h, h, h, -h, h, h);
    face(NORMAL_PACK(0, 0, -512), h, -h, -h, -h, -h, -h, -h, h, -h, h, h, -h);
    face(NORMAL_PACK(511, 0, 0), h, -h, h, h, -h, -h, h, h, -h, h, h, h);
    face(NORMAL_PACK(-512, 0, 0), -h, -h, -h, -h, -h, h, -h, h, h, -h, h, -h);
    face(NORMAL_PACK(0, 511, 0), -h, h, h, h, h, h, h, h, -h, -h, h, -h);
    face(NORMAL_PACK(0, -512, 0), -h, -h, -h, h, -h, -h, h, -h, h, -h, -h, h);
    glEnd();
}

static void draw_scene(u32 frame)
{
    glMatrixMode(GL_PROJECTION);
    glLoadIdentity();
    gluPerspective(60, 256.0 / 192.0, 0.1, 40);
    glMatrixMode(GL_MODELVIEW);
    glLoadIdentity();
    glTranslatef32(0, 0, inttof32(-7));
    glRotateXi(degreesToAngle(25));
    glRotateYi((int)(frame * 40));

    glLight(0, RGB15(31, 31, 31), 0, floattov10(-0.7), floattov10(-0.7));
    glLight(1, RGB15(31, 12, 8), floattov10(0.7), 0, floattov10(-0.7));
    glMaterialf(GL_AMBIENT, RGB15(8, 8, 8));
    glMaterialf(GL_DIFFUSE, RGB15(24, 24, 24));
    glMaterialf(GL_SPECULAR, BIT(15) | RGB15(12, 12, 12));
    glMaterialf(GL_EMISSION, RGB15(2, 2, 2));
    glPolyFmt(POLY_ALPHA(31) | POLY_CULL_BACK | POLY_FORMAT_LIGHT0 | POLY_FORMAT_LIGHT1 | POLY_FOG | POLY_ID(1));

    for (int gz = 0; gz < GRID; gz++)
        for (int gx = 0; gx < GRID; gx++)
        {
            glBindTexture(0, textures[(gx + gz) & 3]);
            glPushMatrix();
            glTranslatef32(floattof32(0.55) * (gx - GRID / 2), 0, floattof32(0.55) * (gz - GRID / 2));
            glRotateYi((int)(frame * 150 + gx * 900));
            glRotateXi((int)(frame * 90 + gz * 700));
            cube();
            glPopMatrix(1);
        }

    // Four overlapping screen-sized translucent quads: fill-rate stress.
    glBindTexture(0, 0);
    glLoadIdentity();
    for (int i = 0; i < 4; i++)
    {
        glPolyFmt(POLY_ALPHA(3) | POLY_CULL_NONE | POLY_ID(10 + i));
        glBegin(GL_QUADS);
        glColor3b(255 * (i & 1), 255 * ((i >> 1) & 1), 128);
        v16 z = floattov16(-1.0 - i * 0.1);
        glVertex3v16(floattov16(-2), floattov16(-2), z);
        glVertex3v16(floattov16(2), floattov16(-2), z);
        glVertex3v16(floattov16(2), floattov16(2), z);
        glVertex3v16(floattov16(-2), floattov16(2), z);
        glEnd();
    }
    glColor3b(255, 255, 255);
    polys_last = GFX_POLYGON_RAM_USAGE;
    glFlush(0);
}

int main(void)
{
    videoSetMode(MODE_0_3D);
    videoSetModeSub(MODE_5_2D);
    vramSetBankA(VRAM_A_TEXTURE);
    vramSetBankB(VRAM_B_MAIN_SPRITE);
    vramSetBankC(VRAM_C_SUB_BG);
    vramSetBankD(VRAM_D_SUB_SPRITE);
    vramSetBankE(VRAM_E_MAIN_BG);
    lcdMainOnTop();

    irqSet(IRQ_VBLANK, on_vblank);
    irqEnable(IRQ_VBLANK);

    // --- 3D ---
    glInit();
    glEnable(GL_TEXTURE_2D | GL_ANTIALIAS | GL_BLEND | GL_FOG | GL_OUTLINE);
    glClearColor(2, 2, 6, 31);
    glClearPolyID(63);
    glClearDepth(0x7FFF);
    glViewport(0, 0, 255, 191);
    glFogShift(6);
    glFogColor(4, 4, 10, 31);
    glFogOffset(0x6000);
    for (int i = 0; i < 32; i++)
        glFogDensity(i, i * 4);
    glSetOutlineColor(0, RGB15(31, 31, 0));
    make_textures();

    // --- main: BG1 tiled stripes over the 3D layer, 64 sprites ---
    int bg1 = bgInit(1, BgType_Text4bpp, BgSize_T_256x256, 0, 1);
    bgSetPriority(bg1, 0);
    bgSetPriority(0, 1);
    u16 *tiles = bgGetGfxPtr(bg1);
    u16 *map = bgGetMapPtr(bg1);
    for (int i = 0; i < 16; i++)
        tiles[16 + i] = (i & 2) ? 0x1111 : 0x0000; // tile 1: stripes, colour 1
    for (int i = 0; i < 32 * 32; i++)
        map[i] = ((i / 32 + i) % 11 == 0) ? 1 : 0;
    BG_PALETTE[1] = RGB15(31, 31, 31);

    oamInit(&oamMain, SpriteMapping_1D_32, false);
    oamInit(&oamSub, SpriteMapping_1D_32, false);
    u16 *gfx_main = oamAllocateGfx(&oamMain, SpriteSize_16x16, SpriteColorFormat_256Color);
    u16 *gfx_sub = oamAllocateGfx(&oamSub, SpriteSize_16x16, SpriteColorFormat_256Color);
    for (int i = 0; i < 16 * 16 / 2; i++)
    {
        int x = (i * 2) & 15, y = (i * 2) >> 4;
        u8 a = (x + y) & 7 ? 1 + ((x ^ y) & 3) : 0;
        u8 b = (x + 1 + y) & 7 ? 1 + (((x + 1) ^ y) & 3) : 0;
        gfx_main[i] = gfx_sub[i] = a | (b << 8);
    }
    for (int i = 1; i < 5; i++)
    {
        SPRITE_PALETTE[i] = RGB15(8 * i - 1, 31 - 6 * i, 16);
        SPRITE_PALETTE_SUB[i] = RGB15(31 - 6 * i, 8 * i - 1, 20);
    }

    // --- sub: 16bpp bitmap ---
    int bg_bot = bgInitSub(3, BgType_Bmp16, BgSize_B16_256x256, 0, 0);
    u16 *vram_bot = bgGetGfxPtr(bg_bot);
    for (int y = 0; y < 256; y++)
        for (int x = 0; x < 256; x++)
            vram_bot[y * 256 + x] = RGB15((x >> 3) & 31, (y >> 3) & 31, ((x + y) >> 4) & 31) | BIT(15);
    fill_rect(vram_bot, 0, 0, PCT_W, 4 * CELL, C_BLACK);

    while (1)
    {
        u32 frame = vblanks;
        draw_scene(frame);

        for (int i = 0; i < 64; i++)
        {
            int x = (i * 37 + frame * (1 + (i & 3))) % 272 - 16;
            int y = (i * 23 + frame * (1 + (i >> 4))) % 208 - 16;
            oamSet(&oamMain, i, x, y, 0, 0, SpriteSize_16x16, SpriteColorFormat_256Color, gfx_main, -1, false, false, false, false, false);
        }
        for (int i = 0; i < 128; i++)
        {
            int x = (i * 53 + frame * (1 + (i & 3))) % 272 - 16;
            int y = 64 + (i * 29 + frame * (1 + (i >> 5))) % 144 - 16;
            oamSet(&oamSub, i, x, y, 0, 0, SpriteSize_16x16, SpriteColorFormat_256Color, gfx_sub, -1, false, false, false, false, false);
        }

        swiWaitForVBlank();
        oamUpdate(&oamMain);
        oamUpdate(&oamSub);
        bgSetScroll(bg1, frame & 255, (frame >> 1) & 255);
        bgUpdate();
        // Bottom rows 0..63 hold the cells; scroll only the picture below.
        REG_BG3Y_SUB = 0;
        int polys = polys_last;
        draw_bits(vram_bot, 0, 0, vblanks & 0xFFFF, 16);
        draw_bits(vram_bot, 0, 1, (u32)polys & 0xFFFF, 16);
        for (int x = 0; x < PCT_W; x++)
            vram_bot[(64 + (frame % 128)) * 256 + x] ^= 0x7FFF;
    }
}
