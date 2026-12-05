/* Minimal libretro-common memory_stream for cores that expect RetroArch to
 * provide it when statically linked (melonDS libretro savestates).
 * Copyright 2026 PictoChat contributors. GPL-2.0-or-later. */
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <stdio.h>

typedef struct memstream { uint8_t *buf; uint64_t size, ptr, max; unsigned writing; } memstream_t;
static uint8_t *g_buf; static uint64_t g_size, g_last;

void memstream_set_buffer(uint8_t *buffer, uint64_t size) { g_buf = buffer; g_size = size; }
uint64_t memstream_get_last_size(void) { return g_last; }
memstream_t *memstream_open(unsigned writing)
{
    if (!g_buf) return NULL;
    memstream_t *s = (memstream_t *)calloc(1, sizeof *s);
    s->buf = g_buf; s->size = g_size; s->writing = writing;
    g_buf = NULL; g_size = 0;
    return s;
}
void memstream_close(memstream_t *s) { if (!s) return; g_last = s->writing ? s->max : s->ptr; free(s); }
uint64_t memstream_read(memstream_t *s, void *data, uint64_t n)
{
    if (s->ptr + n > s->size) n = s->size - s->ptr;
    memcpy(data, s->buf + s->ptr, n); s->ptr += n; return n;
}
uint64_t memstream_write(memstream_t *s, const void *data, uint64_t n)
{
    if (s->ptr + n > s->size) n = s->size - s->ptr;
    memcpy(s->buf + s->ptr, data, n); s->ptr += n; if (s->ptr > s->max) s->max = s->ptr; return n;
}
int64_t memstream_seek(memstream_t *s, int64_t off, int whence)
{
    int64_t base = whence == SEEK_SET ? 0 : whence == SEEK_CUR ? (int64_t)s->ptr : (int64_t)s->size;
    int64_t p = base + off; if (p < 0 || (uint64_t)p > s->size) return -1; s->ptr = (uint64_t)p; return 0;
}
uint64_t memstream_pos(memstream_t *s) { return s->ptr; }
void memstream_rewind(memstream_t *s) { s->ptr = 0; }
uint64_t memstream_get_ptr(memstream_t *s) { return s->ptr; }
int memstream_getc(memstream_t *s) { return s->ptr < s->size ? s->buf[s->ptr++] : EOF; }
void memstream_putc(memstream_t *s, int c) { if (s->ptr < s->size) s->buf[s->ptr++] = (uint8_t)c; if (s->ptr > s->max) s->max = s->ptr; }
