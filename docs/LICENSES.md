# Licences and asset boundaries

## This project
- All console geometry, pixel glyphs, UI sprites, charms, stickers, cartridge models and sound effects are original and generated in code.
- **Open decision for the owner (before any public deployment):** the repository has no `LICENSE` file yet. If a GPL emulator core is shipped with the site (see below), the simplest compliant choice is to license this repository under a GPL-compatible licence (e.g. GPL-3.0-or-later). Until a licence is chosen, nothing is deployed.

## Runtime dependencies
| Package | Version | Licence |
| --- | --- | --- |
| three | 0.181.2 | MIT |
| react, react-dom | 19.3.1 | MIT |
| @react-three/fiber | 9.8.2 | MIT |
| @react-three/drei | 10.7.9 | MIT |
| zustand | 5.1.0 | MIT |
| ws (server) | 8.23.1 | MIT |

## Emulator core
_Filled in when the baseline core is selected (see [EMULATORS.md](EMULATORS.md))._ Requirements we follow for any GPL core compiled to WebAssembly:
- Ship its licence text next to the served core files.
- Record the exact upstream commit and our build scripts (`scripts/cores/<core>/`) so the corresponding source can be provided; link to it from the app's about/credits.
- Note any modifications we make.
- Compiling to WebAssembly does not change these obligations.

## Things the app never ships
- Commercial game ROMs, proprietary BIOS or firmware, commercial artwork, extracted Nintendo assets, or links to unauthorized downloads.
- Users import their own game files and (if a core needs them) BIOS/firmware locally; these stay in their browser's storage.
- Test ROMs under `tests/fixtures/` are our own homebrew (or clearly licensed homebrew, recorded below) and are excluded from production builds.

## Test fixtures
_Recorded per fixture when added._

This is an unofficial, independently developed fan recreation, not affiliated with or endorsed by Nintendo.
