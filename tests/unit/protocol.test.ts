import { describe, expect, it } from "vitest";
import {
  COMPOSE_H,
  COMPOSE_LINE_H,
  COMPOSE_W,
  DRAWING_DESCRIPTION_MAX,
  NICKNAME_MAX,
  PROFILE_MESSAGE_MAX,
  PROTOCOL_VERSION,
  PRIVATE_PREFERENCE_LIMIT,
  createBitmap,
  encodeBitmap,
  parseClientMsg,
  sanitizeNickname,
} from "@dualscreen/shared";

const hello = (over: Record<string, unknown> = {}) =>
  JSON.stringify({ t: "hello", v: PROTOCOL_VERSION, session: "ABC123", nickname: "Dani", color: 3, ...over });

const oneLine = encodeBitmap(createBitmap(COMPOSE_W, COMPOSE_LINE_H));
const send = (over: Record<string, unknown> = {}) =>
  JSON.stringify({ t: "send", id: "abcdef123456", w: COMPOSE_W, h: COMPOSE_LINE_H, data: oneLine, ...over });

describe("parseClientMsg: well-formed", () => {
  it("accepts every message type", () => {
    expect(parseClientMsg(hello())).toMatchObject({ t: "hello", nickname: "Dani" });
    expect(parseClientMsg(hello({ resume: "a".repeat(24) }))).toMatchObject({ resume: "a".repeat(24) });
    expect(parseClientMsg('{"t":"join","room":3,"since":7}')).toEqual({ t: "join", room: 3, since: 7 });
    expect(parseClientMsg('{"t":"leave"}')).toEqual({ t: "leave" });
    expect(parseClientMsg('{"t":"profile","nickname":"x","color":15}')).toEqual({ t: "profile", nickname: "x", color: 15 });
    expect(parseClientMsg('{"t":"ping","n":1}')).toEqual({ t: "ping", n: 1 });
    expect(parseClientMsg(send())).toMatchObject({ t: "send", h: COMPOSE_LINE_H });
    expect(parseClientMsg('{"t":"report","member":"abcdef123456","seq":4}')).toEqual({
      t: "report",
      member: "abcdef123456",
      seq: 4,
    });
  });

  it("drops unknown extra fields", () => {
    const m = parseClientMsg(hello({ admin: true, extra: { a: 1 } })) as any;
    expect(m.admin).toBeUndefined();
    expect(m.extra).toBeUndefined();
  });

  it("keeps optional plain drawing descriptions with the bitmap", () => {
    expect(parseClientMsg(send())).not.toHaveProperty("description");
    expect(parseClientMsg(send({ description: "  A bee\n in the garden \u202E" })))
      .toHaveProperty("description", "A bee in the garden");
    expect(parseClientMsg(send({ description: "a".repeat(DRAWING_DESCRIPTION_MAX + 1) }))).toBeNull();
    expect(parseClientMsg(send({ description: { text: "A bee" } }))).toBeNull();
  });

  it("validates and bounds invitation safety credentials and block frames", () => {
    const credential = "a".repeat(64);
    const peer = "b".repeat(22);
    expect(parseClientMsg(hello({ privateSafety: { credential, blocked: [peer, peer], extra: true } })))
      .toMatchObject({ privateSafety: { credential, blocked: [peer] } });
    expect(parseClientMsg(hello({ privateSafety: { credential, blocked: Array(PRIVATE_PREFERENCE_LIMIT + 1).fill(peer) } }))).toBeNull();
    expect(parseClientMsg(hello({ privateSafety: { credential: peer, blocked: [] } }))).toBeNull();
    expect(parseClientMsg(hello({ privateSafety: { credential, blocked: ["room-wide-id"] } }))).toBeNull();
    expect(parseClientMsg(JSON.stringify({ t: "private_block", peer, blocked: false }))).toEqual({ t: "private_block", peer, blocked: false });
    expect(parseClientMsg(JSON.stringify({ t: "private_block", peer, blocked: "false" }))).toBeNull();
  });
});

describe("profile messages", () => {
  const frames = (message?: unknown) => [
    hello({ message }),
    JSON.stringify({ t: "profile", nickname: "Dani", color: 3, message }),
  ];

  it("accepts missing and explicitly cleared messages", () => {
    for (const raw of frames()) expect(parseClientMsg(raw)).not.toBeNull();
    for (const raw of frames("")) expect(parseClientMsg(raw)).toHaveProperty("message", "");
  });

  it("normalizes and filters messages using the nickname rules", () => {
    for (const raw of frames("  か\u3099\n\u202e e\u0301\u200b ")) {
      expect(parseClientMsg(raw)).toHaveProperty("message", "が é");
    }
  });

  it("accepts 26 code points and rejects 27", () => {
    const max = "😀".repeat(PROFILE_MESSAGE_MAX);
    for (const raw of frames(max)) expect(parseClientMsg(raw)).toHaveProperty("message", max);
    for (const raw of frames(max + "A")) expect(parseClientMsg(raw)).toBeNull();
  });

  it.each([null, 1, {}, "\u0300\u0301", " ".repeat(PROFILE_MESSAGE_MAX * 8 + 1)])("rejects invalid message %j", (invalid) => {
    for (const raw of frames(invalid)) expect(parseClientMsg(raw)).toBeNull();
  });

  it("accepts only a boolean birthday flag on join", () => {
    expect(parseClientMsg('{"t":"join","room":0,"birthday":true}')).toHaveProperty("birthday", true);
    expect(parseClientMsg('{"t":"join","room":0,"birthday":"true"}')).toBeNull();
  });
});

describe("parseClientMsg: malicious / malformed", () => {
  it.each([
    ["not JSON", "{nope"],
    ["empty", ""],
    ["JSON null", "null"],
    ["JSON number", "42"],
    ["JSON string", '"hello"'],
    ["array", '[{"t":"leave"}]'],
    ["missing type", "{}"],
    ["numeric type", '{"t":1}'],
    ["unknown type", '{"t":"admin"}'],
    ["prototype key as type", '{"t":"__proto__"}'],
    ["constructor as type", '{"t":"constructor"}'],
    ["wrong protocol version", hello({ v: 999 })],
    ["bad session chars", hello({ session: "../etc" })],
    ["session too long", hello({ session: "A".repeat(33) })],
    ["session too short", hello({ session: "AB" })],
    ["color out of range", hello({ color: 16 })],
    ["negative color", hello({ color: -1 })],
    ["fractional color", hello({ color: 1.5 })],
    ["string color", hello({ color: "3" })],
    ["empty nickname", hello({ nickname: "" })],
    ["nickname only zero-width", hello({ nickname: "\u200b\u200d\ufeff" })],
    ["nickname too long", hello({ nickname: "x".repeat(NICKNAME_MAX + 1) })],
    ["nickname object", hello({ nickname: { toString: "x" } })],
    ["resume too long", hello({ resume: "a".repeat(65) })],
    ["resume bad chars", hello({ resume: "aaaaaaaa<script>" })],
    ["resume number", hello({ resume: 123456789 })],
    ["room out of range", '{"t":"join","room":8}'],
    ["room negative", '{"t":"join","room":-1}'],
    ["room string", '{"t":"join","room":"0"}'],
    ["since negative", '{"t":"join","room":0,"since":-5}'],
    ["since unsafe integer", '{"t":"join","room":0,"since":1e300}'],
    ["ping not integer", '{"t":"ping","n":"x"}'],
    ["ping huge", '{"t":"ping","n":1e400}'],
    ["send bad id", send({ id: "../../x" })],
    ["send short id", send({ id: "abc" })],
    ["send wrong width", send({ w: COMPOSE_W + 1 })],
    ["send height not multiple of a line", send({ h: COMPOSE_LINE_H + 1 })],
    ["send height zero", send({ h: 0 })],
    ["send height too tall", send({ h: COMPOSE_H + COMPOSE_LINE_H })],
    ["send data/dims mismatch", send({ h: COMPOSE_LINE_H * 2 })],
    ["send data not base64", send({ data: "!!!!" })],
    ["send data numeric", send({ data: 12 })],
    ["send bad ink index", send({ data: Buffer.from([255, 16, 255, 0, 255, 0, 255, 0, 255, 0, 255, 0, 255, 0, 255, 0, 255, 0, 255, 0, 255, 0, 255, 0, 255, 0, 255, 0, 255, 0, 255, 0, 255, 0, 168, 0]).toString("base64") })],
    ["send oversized data", send({ data: "A".repeat(200_000) })],
    ["report bad member id", '{"t":"report","member":"<x>"}'],
    ["report seq zero", '{"t":"report","member":"abcdef123456","seq":0}'],
  ])("rejects %s", (_, raw) => {
    expect(parseClientMsg(raw as string)).toBeNull();
  });

  it("rejects absurdly large frames before parsing", () => {
    expect(parseClientMsg(" ".repeat(1_000_000) + '{"t":"leave"}')).toBeNull();
  });

  it("is not affected by prototype-pollution payloads", () => {
    const raw = '{"t":"hello","v":1,"session":"ABC123","nickname":"x","color":1,"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}}}';
    const m = parseClientMsg(raw) as any;
    expect(m).not.toBeNull();
    expect(({} as any).polluted).toBeUndefined();
    expect(m.polluted).toBeUndefined();
    expect(Object.getPrototypeOf(m)).toBe(Object.prototype);
    const p = parseClientMsg('{"t":"profile","nickname":"x","color":1,"__proto__":{"t":"admin"}}') as any;
    expect(p).toEqual({ t: "profile", nickname: "x", color: 1 });
  });

  it("never throws on random input (fuzz)", () => {
    const pieces = ['{', '}', '"t"', ':', '"send"', '"hello"', ',', '"data"', '"', '1', '[', ']', 'null', '"__proto__"', '\\u0000'];
    let seed = 7;
    const r = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    for (let i = 0; i < 5000; i++) {
      const s = Array.from({ length: Math.floor(r() * 20) }, () => pieces[Math.floor(r() * pieces.length)]).join("");
      expect(() => parseClientMsg(s)).not.toThrow();
    }
  });
});

describe("sanitizeNickname", () => {
  it.each([
    ["trims and collapses whitespace", "  a   b\t\nc ", "a b c"],
    ["strips C0/C1 controls", "a\u0000b\u0007c\u009f", "abc"],
    ["strips zero-width chars", "a\u200bb\u200c\u200dc\u2060\ufeff", "abc"],
    ["strips bidi overrides and isolates", "\u202eevil\u202c\u2066x\u2069", "evilx"],
    ["strips line separators", "a\u2028b\u2029", "ab"],
    ["strips tag characters", "a\u{E0041}\u{E007F}b", "ab"],
    ["strips soft hyphen", "a\u00adb", "ab"],
    ["strips Hangul filler", "\u3164a", "a"],
    ["normalises to NFC", "e\u0301", "\u00e9"],
    ["limits stacked combining marks", "a\u0300\u0301\u0302\u0303\u0304", "\u00e0\u0301\u0302"],
    ["keeps emoji as one char each", "😀😀", "😀😀"],
    ["keeps non-latin scripts", "ピクト", "ピクト"],
  ])("%s", (_, input, out) => {
    expect(sanitizeNickname(input)).toBe(out);
  });

  it.each([
    ["non-string", 42],
    ["empty after stripping", "\u200b \u202e"],
    ["only combining marks", "\u0300\u0301"],
    ["too many characters", "abcdefghijk"],
    ["huge input", "a".repeat(10_000)],
  ])("rejects %s", (_, input) => {
    expect(sanitizeNickname(input)).toBeNull();
  });

  it("counts length in code points, not UTF-16 units", () => {
    expect(sanitizeNickname("😀".repeat(NICKNAME_MAX))).toBe("😀".repeat(NICKNAME_MAX));
  });
});
