import type { ReactElement } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { NetEvent } from "../../client/src/apps/pictochat/net";
import { attachKeyboard } from "../../client/src/input/keyboard";
import type { System } from "../../client/src/os/System";
import { People } from "../../client/src/ui/People";

const me = { id: "alice001", nickname: "Alice", color: 1 };
const other = { id: "bob00001", nickname: "Bob", color: 2 };
const net = { me, members: [me, other], room: 0, report: vi.fn(), isMuted: () => false, on: vi.fn() };
vi.mock("../../client/src/apps/pictochat/session", () => ({ currentNet: () => net }));
vi.mock("../../client/src/os/System", () => ({ system: { subscribe: () => () => {} } }));

// Call the component and its handlers with state retained across renders, without a DOM.
let states: unknown[];
let effects: (() => void)[];
let index: number;
vi.mock("react", async (original) => ({
  ...await original<typeof import("react")>(),
  useReducer: () => [0, () => {}],
  useEffect: (effect: () => void) => effects.push(effect),
  useSyncExternalStore: (_subscribe: unknown, getSnapshot: () => unknown) => getSnapshot(),
  useState: (initial: unknown) => {
    const i = index++;
    if (!(i in states)) states[i] = typeof initial === "function" ? initial() : initial;
    return [states[i], (next: unknown) => { states[i] = typeof next === "function" ? next(states[i]) : next; }];
  },
}));

type Element = ReactElement<{ children?: unknown; onClick?: () => void; onKeyDown?: (e: Event) => void; disabled?: boolean }>;
function render() {
  index = 0;
  effects = [];
  return People() as Element;
}

function button(label: string, node: unknown = render()): Element | undefined {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = button(label, child ?? null);
      if (found) return found;
    }
  } else if (node && typeof node === "object" && "props" in node) {
    const element = node as Element;
    if (element.type === "button" && element.props.children === label) return element;
    return button(label, element.props.children ?? null);
  }
}

beforeEach(() => {
  states = [];
  vi.stubGlobal("confirm", () => true);
  net.report.mockReset();
  net.on.mockReset();
  const closed = render();
  effects.forEach((effect) => effect());
  (closed.props.children as Element[])[0].props.onClick!();
});
afterEach(() => vi.unstubAllGlobals());

it("confirms People reports only on acknowledgement and allows retry after failure", () => {
  const deliver = (event: NetEvent) => net.on.mock.calls[0][0](event);
  net.report.mockReturnValueOnce(false).mockReturnValue(true);
  button("Report")!.props.onClick!();
  expect(button("Report")?.props.disabled).toBe(false);
  expect(button("Reported")).toBeUndefined();

  button("Report")!.props.onClick!();
  expect(button("Reporting…")?.props.disabled).toBe(true);
  deliver({ t: "error", code: "rate_limited", message: "slow down", id: "drawing001" });
  expect(button("Reporting…")?.props.disabled).toBe(true);
  deliver({ t: "error", code: "rate_limited", message: "too many reports" });
  expect(button("Report")?.props.disabled).toBe(false);

  button("Report")!.props.onClick!();
  deliver({ t: "status", status: "offline" });
  expect(button("Report")?.props.disabled).toBe(false);
  button("Report")!.props.onClick!();
  deliver({ t: "reported", member: other.id });
  expect(button("Reported")?.props.disabled).toBe(true);
});

it.each(["Mute", "Report"])("keeps Enter on the People %s button out of console keyboard routing", (label) => {
  const tree = render();
  expect(button(label, tree)).toBeDefined();
  const window = new EventTarget();
  vi.stubGlobal("HTMLElement", class {});
  vi.stubGlobal("addEventListener", window.addEventListener.bind(window));
  vi.stubGlobal("removeEventListener", window.removeEventListener.bind(window));
  const text = vi.fn();
  const detach = attachKeyboard({ wantsText: true, text } as unknown as System);
  try {
    const enter = Object.assign(new Event("keydown", { bubbles: true, cancelable: true }), { key: "Enter", code: "Enter" });
    const stop = vi.spyOn(enter, "stopPropagation");
    tree.props.onKeyDown?.(enter);
    if (!stop.mock.calls.length) window.dispatchEvent(enter);
    expect(text).not.toHaveBeenCalled();
    expect(enter.defaultPrevented).toBe(false);
  } finally {
    detach();
  }
});
