#!/usr/bin/env bash
# Runs inside the emscripten/emsdk image. Inputs: /melonds (upstream source at
# the pinned commit), /frontend (our C ABI). Output: /out/<variant>/.
set -euo pipefail
JOBS="$(nproc)"
build_variant() {
  local name="$1" flags="$2"
  local bdir="/work/build-$name"
  emcmake cmake -S /melonds -B "$bdir" -G "Unix Makefiles" \
    -DCMAKE_BUILD_TYPE=Release \
    -DBUILD_QT_SDL=OFF -DENABLE_JIT=OFF -DENABLE_OGLRENDERER=OFF -DENABLE_GDBSTUB=OFF \
    -DENABLE_LTO_RELEASE=OFF \
    -DCMAKE_C_FLAGS="$flags" -DCMAKE_CXX_FLAGS="$flags" >/dev/null
  cmake --build "$bdir" --target core -j"$JOBS" >/dev/null
  mkdir -p "/out/$name"
  em++ $flags -std=c++17 -fwrapv \
    -I/melonds/src -I"$bdir/src" \
    /frontend/dualscreen_melonds.cpp \
    "$bdir/src/libcore.a" "$bdir/src/teakra/src/libteakra.a" \
    -o "/out/$name/melonds.mjs" \
    -sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=createMelonDS \
    -sENVIRONMENT=web,worker,node -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=64MB \
    -sSTACK_SIZE=1MB -sFILESYSTEM=1 -sEXIT_RUNTIME=0 -sINVOKE_RUN=0 \
    -sEXPORTED_RUNTIME_METHODS=HEAPU8,HEAP16,HEAPU32 \
    -sEXPORTED_FUNCTIONS=_malloc,_free \
    -sASSERTIONS=0
  ls -la "/out/$name"
}
build_variant base "-O3"
build_variant simd "-O3 -msimd128"
