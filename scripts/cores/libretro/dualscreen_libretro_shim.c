/*
 * Minimal libretro frontend for PictureChat's emulator benchmarks.
 * Copyright 2026 PictoChat contributors. Licensed GPL-2.0-or-later so it can
 * be linked with GPL-2 (DeSmuME) and GPL-3 (melonDS) libretro cores.
 *
 * Exposes the same C ABI as scripts/cores/melonds/frontend (pc_*), so the
 * JavaScript side and the benchmark harness are identical for every core.
 * Single-threaded; no RetroArch. Video is converted to RGBA8888.
 */
#include <emscripten/emscripten.h>
#include <stdarg.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <dirent.h>

#include "libretro.h"

// Older cores vendor an older libretro.h.
#ifndef RETRO_ENVIRONMENT_GET_CORE_OPTIONS_VERSION
#define RETRO_ENVIRONMENT_GET_CORE_OPTIONS_VERSION 52
#endif
#ifndef RETRO_DEVICE_ID_JOYPAD_MASK
#define RETRO_DEVICE_ID_JOYPAD_MASK 256
#endif

#define MAX_OPTS 128
static struct { char key[96]; char value[96]; int user; } opts[MAX_OPTS];
static int nopts = 0;

static enum retro_pixel_format pixfmt = RETRO_PIXEL_FORMAT_0RGB1555;
static uint32_t *frame = NULL;
static int frame_w = 0, frame_h = 0, frame_cap = 0;
static int want_draw = 1;

#define AUDIO_CAP (48000 * 2)
static int16_t audio_ring[AUDIO_CAP * 2];
static int audio_r = 0, audio_w = 0, audio_n = 0;

static uint32_t keys = 0;
static int touching = 0, touch_x = 0, touch_y = 0;
static int loaded = 0;
static double sample_rate = 32768;
static char game_path[256] = "/game/game.nds";

static uint8_t *save_copy = NULL;
static int save_copy_len = 0;
static uint32_t save_hash = 0;

static void opt_set(const char *key, const char *value, int user)
{
    for (int i = 0; i < nopts; i++)
        if (!strcmp(opts[i].key, key))
        {
            if (user || !opts[i].user)
            {
                snprintf(opts[i].value, sizeof opts[i].value, "%s", value);
                opts[i].user |= user;
            }
            return;
        }
    if (nopts >= MAX_OPTS)
        return;
    snprintf(opts[nopts].key, sizeof opts[nopts].key, "%s", key);
    snprintf(opts[nopts].value, sizeof opts[nopts].value, "%s", value);
    opts[nopts].user = user;
    nopts++;
}

static const char *opt_get(const char *key)
{
    for (int i = 0; i < nopts; i++)
        if (!strcmp(opts[i].key, key))
            return opts[i].value;
    return NULL;
}

static void log_printf(enum retro_log_level level, const char *fmt, ...)
{
    if (level < RETRO_LOG_WARN)
        return;
    va_list ap;
    va_start(ap, fmt);
    vfprintf(stderr, fmt, ap);
    va_end(ap);
}

static bool environment(unsigned cmd, void *data)
{
    switch (cmd)
    {
    case RETRO_ENVIRONMENT_GET_SYSTEM_DIRECTORY:
        *(const char **)data = "/system";
        return true;
    case RETRO_ENVIRONMENT_GET_SAVE_DIRECTORY:
        *(const char **)data = "/saves";
        return true;
    case RETRO_ENVIRONMENT_SET_PIXEL_FORMAT:
        pixfmt = *(const enum retro_pixel_format *)data;
        return true;
    case RETRO_ENVIRONMENT_GET_LOG_INTERFACE:
        ((struct retro_log_callback *)data)->log = log_printf;
        return true;
    case RETRO_ENVIRONMENT_GET_CAN_DUPE:
        *(bool *)data = true;
        return true;
    case RETRO_ENVIRONMENT_GET_CORE_OPTIONS_VERSION:
        *(unsigned *)data = 0; // forces the legacy SET_VARIABLES path
        return true;
    case RETRO_ENVIRONMENT_SET_VARIABLES:
    {
        const struct retro_variable *v = (const struct retro_variable *)data;
        for (; v && v->key; v++)
        {
            // "Description; default|other|..." -> default
            const char *semi = strchr(v->value, ';');
            if (!semi)
                continue;
            semi++;
            while (*semi == ' ')
                semi++;
            char def[96];
            int n = 0;
            while (semi[n] && semi[n] != '|' && n < 95)
            {
                def[n] = semi[n];
                n++;
            }
            def[n] = 0;
            opt_set(v->key, def, 0);
        }
        return true;
    }
    case RETRO_ENVIRONMENT_GET_VARIABLE:
    {
        struct retro_variable *v = (struct retro_variable *)data;
        v->value = opt_get(v->key);
        return v->value != NULL;
    }
    case RETRO_ENVIRONMENT_GET_VARIABLE_UPDATE:
        *(bool *)data = false;
        return true;
    case RETRO_ENVIRONMENT_GET_LANGUAGE:
        *(unsigned *)data = RETRO_LANGUAGE_ENGLISH;
        return true;
    case RETRO_ENVIRONMENT_SET_INPUT_DESCRIPTORS:
    case RETRO_ENVIRONMENT_SET_CONTROLLER_INFO:
    case RETRO_ENVIRONMENT_SET_SUPPORT_NO_GAME:
    case RETRO_ENVIRONMENT_SET_PERFORMANCE_LEVEL:
    case RETRO_ENVIRONMENT_SET_GEOMETRY:
    case RETRO_ENVIRONMENT_SET_SYSTEM_AV_INFO:
        return true;
    default:
        return false;
    }
}

static void ensure_frame(int w, int h)
{
    if (w * h > frame_cap)
    {
        free(frame);
        frame = (uint32_t *)malloc((size_t)w * h * 4);
        frame_cap = w * h;
    }
    frame_w = w;
    frame_h = h;
}

static void video_refresh(const void *data, unsigned width, unsigned height, size_t pitch)
{
    if (!data || !want_draw)
        return;
    ensure_frame((int)width, (int)height);
    for (unsigned y = 0; y < height; y++)
    {
        uint32_t *dst = frame + y * width;
        const uint8_t *row = (const uint8_t *)data + y * pitch;
        if (pixfmt == RETRO_PIXEL_FORMAT_XRGB8888)
        {
            const uint32_t *src = (const uint32_t *)row;
            for (unsigned x = 0; x < width; x++)
            {
                uint32_t p = src[x];
                dst[x] = 0xFF000000u | ((p & 0xFF) << 16) | (p & 0xFF00) | ((p >> 16) & 0xFF);
            }
        }
        else if (pixfmt == RETRO_PIXEL_FORMAT_RGB565)
        {
            const uint16_t *src = (const uint16_t *)row;
            for (unsigned x = 0; x < width; x++)
            {
                uint32_t p = src[x];
                uint32_t r = (p >> 11) & 31, g = (p >> 5) & 63, b = p & 31;
                r = (r << 3) | (r >> 2);
                g = (g << 2) | (g >> 4);
                b = (b << 3) | (b >> 2);
                dst[x] = 0xFF000000u | (b << 16) | (g << 8) | r;
            }
        }
        else
        {
            const uint16_t *src = (const uint16_t *)row;
            for (unsigned x = 0; x < width; x++)
            {
                uint32_t p = src[x];
                uint32_t r = (p >> 10) & 31, g = (p >> 5) & 31, b = p & 31;
                r = (r << 3) | (r >> 2);
                g = (g << 3) | (g >> 2);
                b = (b << 3) | (b >> 2);
                dst[x] = 0xFF000000u | (b << 16) | (g << 8) | r;
            }
        }
    }
}

static size_t audio_batch(const int16_t *data, size_t frames)
{
    for (size_t i = 0; i < frames; i++)
    {
        if (audio_n >= AUDIO_CAP)
        { // drop oldest
            audio_r = (audio_r + 1) % AUDIO_CAP;
            audio_n--;
        }
        audio_ring[audio_w * 2] = data[i * 2];
        audio_ring[audio_w * 2 + 1] = data[i * 2 + 1];
        audio_w = (audio_w + 1) % AUDIO_CAP;
        audio_n++;
    }
    return frames;
}

static void audio_sample(int16_t l, int16_t r)
{
    int16_t s[2] = {l, r};
    audio_batch(s, 1);
}

static void input_poll(void) {}

// Our KEY bit -> RETRO_DEVICE_ID_JOYPAD_*
static const int KEYMAP[12] = {
    RETRO_DEVICE_ID_JOYPAD_A, RETRO_DEVICE_ID_JOYPAD_B, RETRO_DEVICE_ID_JOYPAD_SELECT,
    RETRO_DEVICE_ID_JOYPAD_START, RETRO_DEVICE_ID_JOYPAD_RIGHT, RETRO_DEVICE_ID_JOYPAD_LEFT,
    RETRO_DEVICE_ID_JOYPAD_UP, RETRO_DEVICE_ID_JOYPAD_DOWN, RETRO_DEVICE_ID_JOYPAD_R,
    RETRO_DEVICE_ID_JOYPAD_L, RETRO_DEVICE_ID_JOYPAD_X, RETRO_DEVICE_ID_JOYPAD_Y,
};

static int16_t input_state(unsigned port, unsigned device, unsigned index, unsigned id)
{
    if (port != 0)
        return 0;
    if (device == RETRO_DEVICE_JOYPAD)
    {
        if (id == RETRO_DEVICE_ID_JOYPAD_MASK)
        {
            int16_t m = 0;
            for (int b = 0; b < 12; b++)
                if (keys & (1u << b))
                    m |= (int16_t)(1 << KEYMAP[b]);
            return m;
        }
        for (int b = 0; b < 12; b++)
            if (KEYMAP[b] == (int)id)
                return (keys & (1u << b)) ? 1 : 0;
        return 0;
    }
    if (device == RETRO_DEVICE_POINTER)
    {
        // Stacked layout 256x384: the touch screen is the lower half.
        if (id == RETRO_DEVICE_ID_POINTER_PRESSED)
            return touching ? 1 : 0;
        if (id == RETRO_DEVICE_ID_POINTER_X)
            return (int16_t)(((touch_x + 0.5) * 65536.0 / 256.0) - 32768.0);
        if (id == RETRO_DEVICE_ID_POINTER_Y)
            return (int16_t)(((192 + touch_y + 0.5) * 65536.0 / 384.0) - 32768.0);
    }
    return 0;
}

static uint32_t fnv(const uint8_t *p, int n)
{
    uint32_t h = 2166136261u;
    for (int i = 0; i < n; i++)
        h = (h ^ p[i]) * 16777619u;
    return h;
}

// Find the battery save the core keeps on disk (DeSmuME: .dsv, melonDS: .sav).
static int find_save_file(char *out, size_t cap)
{
    const char *dirs[] = {"/saves", "/game"};
    for (int d = 0; d < 2; d++)
    {
        DIR *dir = opendir(dirs[d]);
        if (!dir)
            continue;
        struct dirent *e;
        while ((e = readdir(dir)))
        {
            const char *dot = strrchr(e->d_name, '.');
            if (dot && (!strcmp(dot, ".dsv") || !strcmp(dot, ".sav") || !strcmp(dot, ".srm")))
            {
                snprintf(out, cap, "%s/%s", dirs[d], e->d_name);
                closedir(dir);
                return 1;
            }
        }
        closedir(dir);
    }
    return 0;
}

static int refresh_save(void)
{
    void *mem = retro_get_memory_data(RETRO_MEMORY_SAVE_RAM);
    size_t len = retro_get_memory_size(RETRO_MEMORY_SAVE_RAM);
    if (mem && len)
    {
        if ((int)len != save_copy_len)
        {
            free(save_copy);
            save_copy = (uint8_t *)malloc(len);
            save_copy_len = (int)len;
        }
        memcpy(save_copy, mem, len);
        return 1;
    }
    char path[300];
    if (!find_save_file(path, sizeof path))
        return 0;
    struct stat st;
    if (stat(path, &st) != 0 || st.st_size == 0)
        return 0;
    FILE *f = fopen(path, "rb");
    if (!f)
        return 0;
    fseek(f, 0, SEEK_END);
    long n = ftell(f);
    fseek(f, 0, SEEK_SET);
    if (n != save_copy_len)
    {
        free(save_copy);
        save_copy = (uint8_t *)malloc(n > 0 ? n : 1);
        save_copy_len = (int)n;
    }
    fread(save_copy, 1, n, f);
    fclose(f);
    return 1;
}

EMSCRIPTEN_KEEPALIVE int pc_init(int rate)
{
    (void)rate; // libretro cores choose their own rate; reported via pc_sample_rate
    mkdir("/system", 0777);
    mkdir("/saves", 0777);
    mkdir("/game", 0777);
    retro_set_environment(environment);
    retro_set_video_refresh(video_refresh);
    retro_set_audio_sample(audio_sample);
    retro_set_audio_sample_batch(audio_batch);
    retro_set_input_poll(input_poll);
    retro_set_input_state(input_state);
    return 0;
}

EMSCRIPTEN_KEEPALIVE void *pc_malloc(int n) { return malloc(n); }
EMSCRIPTEN_KEEPALIVE void pc_free(void *p) { free(p); }
EMSCRIPTEN_KEEPALIVE void pc_set_option(const char *key, const char *value) { opt_set(key, value, 1); }

static void write_file(const char *path, const uint8_t *data, int len)
{
    FILE *f = fopen(path, "wb");
    if (!f)
        return;
    fwrite(data, 1, len, f);
    fclose(f);
}

EMSCRIPTEN_KEEPALIVE int pc_set_bios(const uint8_t *arm9, int n9, const uint8_t *arm7, int n7, const uint8_t *fw, int nfw)
{
    if (arm9 && n9)
        write_file("/system/bios9.bin", arm9, n9);
    if (arm7 && n7)
        write_file("/system/bios7.bin", arm7, n7);
    if (fw && nfw)
        write_file("/system/firmware.bin", fw, nfw);
    return 0;
}

EMSCRIPTEN_KEEPALIVE int pc_load_rom(const uint8_t *rom, int len, const uint8_t *save, int save_len)
{
    static int inited = 0;
    if (!inited)
    {
        retro_init();
        inited = 1;
    }
    if (loaded)
    {
        retro_unload_game();
        loaded = 0;
    }
    write_file(game_path, rom, len);
    if (save && save_len > 0)
    {
        // Both conventions, so either core finds it.
        write_file("/saves/game.dsv", save, save_len);
        write_file("/saves/game.sav", save, save_len);
        write_file("/game/game.dsv", save, save_len);
        write_file("/game/game.sav", save, save_len);
    }
    struct retro_game_info info = {game_path, NULL, 0, NULL};
    struct retro_system_info sys;
    retro_get_system_info(&sys);
    void *copy = NULL;
    if (!sys.need_fullpath)
    {
        copy = malloc(len);
        memcpy(copy, rom, len);
        info.data = copy;
        info.size = len;
    }
    if (!retro_load_game(&info))
        return -1;
    struct retro_system_av_info av;
    retro_get_system_av_info(&av);
    sample_rate = av.timing.sample_rate;
    loaded = 1;
    if (save && save_len > 0)
    {
        void *mem = retro_get_memory_data(RETRO_MEMORY_SAVE_RAM);
        size_t n = retro_get_memory_size(RETRO_MEMORY_SAVE_RAM);
        if (mem && n)
            memcpy(mem, save, (size_t)save_len < n ? (size_t)save_len : n);
    }
    refresh_save();
    save_hash = save_copy ? fnv(save_copy, save_copy_len) : 0;
    return 0;
}

EMSCRIPTEN_KEEPALIVE double pc_sample_rate(void) { return sample_rate; }

EMSCRIPTEN_KEEPALIVE int pc_run_frame(int draw)
{
    if (!loaded)
        return -1;
    want_draw = draw;
    retro_run();
    return 0;
}

EMSCRIPTEN_KEEPALIVE uint32_t *pc_framebuffer(void) { return frame; }
EMSCRIPTEN_KEEPALIVE int pc_frame_width(void) { return frame_w; }
EMSCRIPTEN_KEEPALIVE int pc_frame_height(void) { return frame_h; }

EMSCRIPTEN_KEEPALIVE int pc_audio(int16_t *out, int max)
{
    int n = 0;
    while (n < max && audio_n > 0)
    {
        if (out)
        {
            out[n * 2] = audio_ring[audio_r * 2];
            out[n * 2 + 1] = audio_ring[audio_r * 2 + 1];
        }
        audio_r = (audio_r + 1) % AUDIO_CAP;
        audio_n--;
        n++;
    }
    return n;
}
EMSCRIPTEN_KEEPALIVE int pc_audio_available(void) { return audio_n; }

EMSCRIPTEN_KEEPALIVE void pc_set_input(uint32_t k, int t, int x, int y, int lid)
{
    (void)lid;
    keys = k;
    touching = t;
    touch_x = x < 0 ? 0 : x > 255 ? 255 : x;
    touch_y = y < 0 ? 0 : y > 191 ? 191 : y;
}

EMSCRIPTEN_KEEPALIVE uint8_t *pc_save_ptr(void)
{
    refresh_save();
    return save_copy;
}
EMSCRIPTEN_KEEPALIVE int pc_save_size(void) { return save_copy_len; }
EMSCRIPTEN_KEEPALIVE int pc_save_dirty(void)
{
    if (!refresh_save())
        return 0;
    return fnv(save_copy, save_copy_len) != save_hash;
}
EMSCRIPTEN_KEEPALIVE int pc_save_take_dirty(void)
{
    if (!refresh_save())
        return 0;
    uint32_t h = fnv(save_copy, save_copy_len);
    int d = h != save_hash;
    save_hash = h;
    return d;
}

EMSCRIPTEN_KEEPALIVE void pc_unload(void)
{
    if (loaded)
        retro_unload_game();
    loaded = 0;
}
