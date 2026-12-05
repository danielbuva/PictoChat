# melonDS WebAssembly core — corresponding source

These files are a WebAssembly build of **melonDS**, an emulator for dual-screen handheld games,
licensed under the **GNU General Public License v3.0 or later** (see `COPYING`;
bundled third-party components are listed in `THIRD-PARTY-NOTICES.txt`).
The browser fetches them only when you start an imported game.

| File | What |
| --- | --- |
| `melonds.mjs`, `melonds.wasm` | baseline build (`-O3`) |
| `melonds-simd.mjs`, `melonds-simd.wasm` | same, compiled with `-msimd128` (used when the browser supports wasm SIMD) |

## Exact source

- Upstream: <https://github.com/melonDS-emu/melonDS>, commit
  `ff972523f8a70e877dd054439876c3c8c6b79197` (2026-11-22), unmodified.
- Our frontend (replaces melonDS's Qt/SDL frontend with a small C ABI for the
  browser; GPL-3.0-or-later): `scripts/cores/melonds/frontend/dualscreen_melonds.cpp`
  in the [DualScreen Space repository](https://github.com/danielbuva/dualscreen-space).
- Build recipe: `scripts/cores/melonds/Dockerfile`, `build-inner.sh`, `build.sh`.
- Toolchain: Docker image `emscripten/emsdk:4.0.10` (amd64,
  `sha256:90b757eb11fa9a0e3ce4d2d9f76d932a56018e4accc37b5a28b2783751e60eb7`)
  or `emscripten/emsdk:4.0.10-arm64` (same Emscripten release; the published
  files were built with the arm64 image).
- CMake options: `BUILD_QT_SDL=OFF ENABLE_JIT=OFF ENABLE_OGLRENDERER=OFF ENABLE_GDBSTUB=OFF ENABLE_LTO_RELEASE=OFF`.

## Rebuild

```bash
scripts/cores/melonds/build.sh          # writes client/public/cores/melonds/
```

The build is deterministic: rebuilding with the same image and commit
reproduces these SHA-256 sums.

```
52f08246196e06c471f43e15cc6ee4d058c70a35c5d1fd5079164c9195233f77  melonds.wasm
aab9767c4eb3d594f43a5e2ba8f5d72f3d4382f5ca553d9efa857116ef98a2e6  melonds-simd.wasm
dde7ff2a47ff9dea238f0c8d426fb7901bc71c498f206a6c090bf1dfa35225a6  melonds.mjs
1fd029a00ed55662f0fbd1207ba49b251a53bbf81a5f72f686060eb19f5889e7  melonds-simd.mjs
```

## Written offer

If you received these files from a deployment of DualScreen Space and cannot reach
the repository above, the operator of that deployment must provide the
complete corresponding source (the upstream commit plus the frontend and
build scripts named here) on request, for at least three years, as required
by GPLv3 section 6.
