import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sha256, sha256Hex } from "../../../client/src/util/sha256";

const hex = (b: Uint8Array) => Buffer.from(b).toString("hex");
const node = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

describe("sha256", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("matches the FIPS test vectors", () => {
    expect(hex(sha256(new TextEncoder().encode("")))).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    expect(hex(sha256(new TextEncoder().encode("abc")))).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(hex(sha256(new TextEncoder().encode("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq"))))
      .toBe("248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1");
  });

  it("matches node across every padding boundary and larger inputs", () => {
    let seed = 11;
    const bytes = (n: number) => Uint8Array.from({ length: n }, () => (seed = (seed * 16807) % 2147483647) & 255);
    for (let n = 0; n <= 200; n++) { const b = bytes(n); expect(hex(sha256(b))).toBe(node(b)); }
    const big = bytes(3 * 1024 * 1024 + 17);
    expect(hex(sha256(big))).toBe(node(big));
  });

  it("gives the same hex without crypto.subtle, including for views into a larger buffer", async () => {
    const buffer = new Uint8Array(4096).map((_, i) => i * 7);
    const view = buffer.subarray(100, 3000);
    const secure = await sha256Hex(view);
    vi.stubGlobal("crypto", {});
    expect(await sha256Hex(view)).toBe(secure);
    expect(await sha256Hex(view.slice().buffer)).toBe(secure);
    expect(secure).toBe(node(view));
  });
});
