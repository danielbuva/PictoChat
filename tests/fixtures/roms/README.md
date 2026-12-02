# Homebrew test ROMs

Our own Nintendo DS test programs, used by the emulator lab, the benchmark
harness (`scripts/emu-bench`) and core tests. Licensed zlib (see `LICENSE`).
They are **fixtures only**: never part of the production build or served by
the app (`scripts/check-dist.mjs` fails the build if any `.nds` reaches
`client/dist`); the Vite dev server exposes them at `/__fixtures/roms/` in
development only.

| ROM | Purpose |
| --- | --- |
| `dual-screen-input` | test patterns on both screens, frame counter, button/touch echo, steady tone, EEPROM save counter |
| `stress-3d` | near-limit 3D scene + 2D layers and sprites, approximating demanding gameplay |

Screen layout and behaviour: [LAYOUT.md](LAYOUT.md).

## Build

```bash
tests/fixtures/roms/build.sh     # Docker; BlocksDS v1.25.0 pinned by image digest
```

Builds are byte-reproducible; `SHA256SUMS` lists the expected hashes. The
built ROMs (≈100 KB each) are committed in `dist/` so tests and CI do not need
Docker; rebuild after changing a source and update `SHA256SUMS`.
