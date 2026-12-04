#!/usr/bin/env bash
# Runs inside emscripten/emsdk. /src/<core> holds each libretro core at its
# pinned commit; links it with our shim into /out/<core>/<core>.{mjs,wasm}.
set -euo pipefail
JOBS="$(nproc)"
link() {
  local name="$1" archive="$2" inc="$3" extra="${4:-}"
  mkdir -p "/out/$name"
  # The libretro makefiles name a static archive *.bc; emcc wants *.a.
  cp "$archive" "/tmp/lib$name.a"
  emcc -O3 -I"$inc" /shim/dualscreen_libretro_shim.c $extra "/tmp/lib$name.a" \
    -o "/out/$name/$name.mjs" \
    -sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=createCore \
    -sENVIRONMENT=web,worker,node -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=128MB \
    -sSTACK_SIZE=1MB -sFILESYSTEM=1 -sEXIT_RUNTIME=0 -sINVOKE_RUN=0 \
    -sEXPORTED_RUNTIME_METHODS=HEAPU8,HEAP16,HEAPU32,stringToNewUTF8,FS \
    -sEXPORTED_FUNCTIONS=_malloc,_free -sASSERTIONS=0 -lidbfs.js
  ls -la "/out/$name"
}
# STATIC_LINKING leaves libretro-common to the frontend (RetroArch); compile
# the parts these cores use from their own vendored copy.
lrc_sources() {
  local lrc="$1" out=""
  for f in compat/compat_strl.c compat/fopen_utf8.c compat/compat_posix_string.c \
           compat/compat_strcasestr.c encodings/encoding_utf.c file/file_path.c \
           streams/file_stream.c streams/file_stream_transforms.c string/stdstring.c \
           vfs/vfs_implementation.c time/rtime.c; do
    [ -f "$lrc/$f" ] && out="$out $lrc/$f"
  done
  echo "$out"
}
for core in ${CORES:-desmume2015 desmume melonds}; do
  case "$core" in
    desmume2015)
      cd /src/desmume2015/desmume
      emmake make -f Makefile.libretro platform=emscripten -j"$JOBS" >/dev/null
      link desmume2015 "$(ls desmume2015_libretro_emscripten.*)" src/libretro-common/include ;;
    desmume)
      cd /src/desmume/desmume/src/frontend/libretro
      emmake make -f Makefile.libretro platform=emscripten -j"$JOBS" >/dev/null
      link desmume "$(ls desmume_libretro_emscripten.*)" ../../libretro-common/include "$(lrc_sources ../../libretro-common) /shim/compat_memstream.c" ;;
    melonds)
      cd /src/melonds
      emmake make -f Makefile platform=emscripten -j"$JOBS" >/dev/null
      lrc=src/libretro/libretro-common
      extra="/shim/compat_memstream.c $(lrc_sources $lrc)"
      link melonds-libretro "$(ls melonds_libretro_emscripten.*)" "$lrc/include" "$extra" ;;
  esac
done
