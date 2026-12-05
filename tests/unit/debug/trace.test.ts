import { describe as suite, expect, it } from "vitest";

class FakeElement {
  constructor(public tagName: string, public id = "", public className = "", private attrs: Record<string, string> = {}, public parentElement: FakeElement | null = null, public textContent = "") {}
  getAttribute(name: string) { return this.attrs[name] ?? null; }
}
Object.assign(globalThis, { Element: FakeElement, window: {}, document: {} });
const { describe } = await import("../../../client/src/debug/trace");

suite("input trace", () => {
  it("describes an element by structure and label only, never its text", () => {
    const main = new FakeElement("MAIN", "stage");
    const list = new FakeElement("DIV", "", "room list extra", {}, main);
    const button = new FakeElement("BUTTON", "", "", { "aria-label": "Chat Room A" }, list, "secret text");
    const text = describe(button as unknown as Element);
    expect(text).toBe("button[Chat Room A] < div.room.list < main#stage");
    expect(text).not.toContain("secret");
  });
});

suite("trace toggle", () => {
  it("remembers ?trace=on until ?trace=off", async () => {
    const store = new Map<string, string>();
    Object.assign(globalThis, { localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) } });
    const { traceEnabled } = await import("../../../client/src/debug/traceToggle");
    expect(traceEnabled("")).toBe(false);
    expect(traceEnabled("?trace=on")).toBe(true);
    expect(traceEnabled("?s=ABC")).toBe(true);
    expect(traceEnabled("?trace=off")).toBe(false);
    expect(traceEnabled("")).toBe(false);
    expect(traceEnabled("?trace")).toBe(true);
  });
});
