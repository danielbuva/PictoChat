import { describe, expect, it } from "vitest";
import { seatedGameId } from "../../../client/src/library/seated";
import type { CartridgeRecord } from "../../../client/src/library/types";

const card = (id: string, gameId: string) => ({ id, gameId }) as CartridgeRecord;

describe("seated game", () => {
  it("maps the seated cartridge record to its ROM checksum, the key saves use", () => {
    const cartridges = [card("uuid-a", "sha-a"), card("uuid-b", "sha-b")];
    expect(seatedGameId({ cartridges, insertedId: "uuid-b" })).toBe("sha-b");
    expect(seatedGameId({ cartridges, insertedId: null })).toBeNull();
    expect(seatedGameId({ cartridges, insertedId: "missing" })).toBeNull();
  });
});
