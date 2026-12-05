#!/usr/bin/env bash
# Builds the homebrew test ROMs reproducibly inside a pinned BlocksDS image.
# Output: tests/fixtures/roms/dist/<name>.nds (gitignored; never served).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
# BlocksDS v1.25.0 (slim, linux/arm64 + amd64). Pin by digest for reproducibility.
IMAGE="${BLOCKSDS_IMAGE:-skylyrac/blocksds:slim-latest@sha256:c5f19b95d9c2f312e6a68ea244d2ed5120203b4b82af9785937a349096f8e5e4}"
mkdir -p "$here/dist"
for rom in dual-screen-input stress-3d; do
  docker run --rm -v "$here/src:/src" -w "/src/$rom" "$IMAGE" \
    sh -c 'make clean >/dev/null && make -j"$(nproc)" SOURCE_DATE_EPOCH=0'
  mv "$here/src/$rom/$rom.nds" "$here/dist/$rom.nds"
  rm -rf "$here/src/$rom/build"
done
( cd "$here/dist" && shasum -a 256 *.nds )
