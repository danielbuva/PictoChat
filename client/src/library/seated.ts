import type { CartridgeRecord } from "./types";

/** The ROM checksum (save key) of the seated cartridge; insertedId is the cartridge's own record ID. */
export function seatedGameId({ cartridges, insertedId }: { cartridges: readonly CartridgeRecord[]; insertedId: string | null }) {
  return insertedId ? cartridges.find((c) => c.id === insertedId)?.gameId ?? null : null;
}
