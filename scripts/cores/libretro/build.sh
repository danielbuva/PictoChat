#!/usr/bin/env bash
# Builds the benchmark-only libretro cores into scripts/emu-bench/.cores/
# (gitignored; served only by the Vite dev server for the lab/harness).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
tag="${EMSDK_TAG:-$( [ "$(uname -m)" = arm64 ] && echo 4.0.10-arm64 || echo 4.0.10 )}"
out="${OUT_DIR:-$root/scripts/emu-bench/.cores}"
docker build -q --build-arg EMSDK_TAG="$tag" -t dualscreen-libretro-cores "$here"
mkdir -p "$out"
docker run --rm -e CORES="${CORES:-desmume2015 desmume melonds}" -v "$out:/out" dualscreen-libretro-cores
( cd "$out" && shasum -a 256 */*.wasm )
