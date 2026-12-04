import { describe, expect, it } from "vitest";
import { isPublicReportReason, publicNicknameAllowed, publicTextAllowed } from "@dualscreen/shared";

describe("public room content policy", () => {
  it("accepts ordinary keyboard text and a range of guest names", () => {
    for (const nickname of ["Pixel artist", "Ana María", "うさぎ", "みかん", "Cloud 42"]) {
      expect(publicNicknameAllowed(nickname)).toBe(true);
    }
    expect(publicTextAllowed("See you tomorrow!")).toBe(true);
    expect(publicTextAllowed("ひらがな。カタカナ")).toBe(true);
    expect(publicTextAllowed("ひらがな。 カタカナ")).toBe(true);
  });

  it("rejects links, reserved identities, known abuse, controls, and overlong text", () => {
    for (const text of ["http://a", "https : //a", "a.example/path", "ｅｘａｍｐｌｅ．com", "127.0.0.1",
      "person@example.com", "don’t f.u.c.k with this", "k1ll yourself", "abc\u0000", "x".repeat(161), " "]) {
      expect(publicTextAllowed(text), text).toBe(false);
    }
    for (const nickname of ["DS Admin", "Ｍｏｄ", "Op.erator", "Staff_1", "PictureChat Support", "x.example"]) {
      expect(publicNicknameAllowed(nickname), nickname).toBe(false);
    }
  });

  it("recognizes only declared report categories", () => {
    expect(isPublicReportReason("inappropriate_name")).toBe(true);
    expect(isPublicReportReason("child_safety")).toBe(true);
    expect(isPublicReportReason("threats")).toBe(true);
    expect(isPublicReportReason("illegal_content")).toBe(true);
    expect(isPublicReportReason("administrator")).toBe(false);
  });
});
