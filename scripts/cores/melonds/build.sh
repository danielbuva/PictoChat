#!/usr/bin/env bash
# Builds the melonDS core (base + SIMD variants) and copies it to
# client/public/cores/melonds/. Requires Docker.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../../.." && pwd)"
tag="${EMSDK_TAG:-$( [ "$(uname -m)" = arm64 ] && echo 4.0.10-arm64 || echo 4.0.10 )}"
out="${OUT_DIR:-$root/client/public/cores/melonds}"
docker build -q --build-arg EMSDK_TAG="$tag" -t dualscreen-melonds "$here"
tmp="$(mktemp -d)"
docker run --rm -v "$tmp:/out" dualscreen-melonds
mkdir -p "$out"
cp "$tmp"/base/melonds.mjs "$tmp"/base/melonds.wasm "$out/"
cp "$tmp"/simd/melonds.mjs "$out/melonds-simd.mjs"
cp "$tmp"/simd/melonds.wasm "$out/melonds-simd.wasm"
sed -i.bak 's/melonds\.wasm/melonds-simd.wasm/g' "$out/melonds-simd.mjs" && rm -f "$out/melonds-simd.mjs.bak"
( cd "$out" && shasum -a 256 melonds*.wasm melonds*.mjs )
rm -rf "$tmp"
