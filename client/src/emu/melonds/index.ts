/**
 * melonDS — the baseline core (see docs/EMULATORS.md for why).
 *
 * Upstream melonDS (GPL-3.0-or-later) built to WebAssembly by
 * scripts/cores/melonds/ with our small C frontend; assets live in
 * client/public/cores/melonds/ and are fetched only when a game starts.
 * Runs homebrew and commercial games without BIOS/firmware (FreeBIOS +
 * generated firmware, direct boot); user-supplied BIOS/firmware is optional.
 */
import { WasmCore, type WasmCoreConfig } from "../WasmCore";
import { prepareOfflineEmulator } from "../../offline";

export const MELONDS_VERSION = "1.1+ff97252";

/** True when the browser can run the SIMD build (feature-detected, no network). */
export function wasmSimdSupported(): boolean {
  try {
    // (module (func (result v128) i32.const 0 i8x16.splat i8x16.popcnt))
    return WebAssembly.validate(
      new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]),
    );
  } catch {
    return false;
  }
}

export function createMelonDS(cfg: Partial<WasmCoreConfig> & { simd?: boolean } = {}) {
  const base = `${import.meta.env.BASE_URL}cores/melonds/`;
  const simd = cfg.simd ?? wasmSimdSupported();
  if (!cfg.url) prepareOfflineEmulator(simd);
  return new WasmCore({
    name: "melonDS",
    version: MELONDS_VERSION,
    url: `${base}${simd ? "melonds-simd.mjs" : "melonds.mjs"}`,
    ...cfg,
  });
}
