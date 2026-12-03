import type { Component, ComponentClass, ComponentType, ReactElement, ReactNode } from "react";
import { expect, it, vi } from "vitest";
import App from "../../client/src/App";
import { FlatView } from "../../client/src/ui/FlatView";
import { Hud } from "../../client/src/ui/Hud";

const mocks = vi.hoisted(() => ({
  setLid: vi.fn(), setView: vi.fn(), loadScene: undefined as (() => Promise<{ default: ComponentType }>) | undefined,
}));
vi.mock("@react-three/fiber", () => { throw new Error("Failed to fetch dynamically imported module"); });
vi.mock("../../client/src/hardware/Stage", () => ({ Stage: () => null, FOV: 30 }));
vi.mock("../../client/src/os/System", () => ({ system: { setLid: mocks.setLid } }));
vi.mock("../../client/src/store/profile", () => {
  const state = { view: "3d", hardware: { model: "lite" }, setView: mocks.setView };
  return { useStore: Object.assign((select: (value: typeof state) => unknown) => select(state), { getState: () => state }) };
});
vi.mock("../../client/src/ui/FlatView", () => ({ FlatView: () => null }));
vi.mock("../../client/src/ui/Hud", () => ({ Hud: () => null }));
vi.mock("../../client/src/ui/theme", () => ({ useThemeMode: () => "light", useThemeDocument: () => {} }));
vi.mock("../../client/src/ui/People", () => ({ People: () => null }));
vi.mock("../../client/src/ui/Games", () => ({ Games: () => null }));
vi.mock("../../client/src/library/useLibrary", () => ({
  useLibrary: (select: (state: unknown) => unknown) => select({ cartridges: [], insertedId: null, seat: () => {}, unseat: async () => {} }),
}));

let webgl = true;
const setWebGL = (available: boolean) => { webgl = available; };
vi.mock("react", async (original) => {
  const react = await original<typeof import("react")>();
  return {
    ...react,
    lazy: (load: () => Promise<{ default: ComponentType }>) => {
      mocks.loadScene = load;
      return react.lazy(load);
    },
    useEffect: (effect: () => void, deps: unknown[]) => { if (deps.length) effect(); },
    useRef: (initial: unknown) => ({ current: initial }),
    useMemo: (factory: () => unknown) => factory(),
    useState: (initial?: unknown) => initial === undefined ? [webgl, setWebGL] : [initial, () => {}],
    useSyncExternalStore: (_subscribe: unknown, snapshot: () => unknown) => snapshot(),
  };
});

it("contains a rejected lazy scene and keeps the flat view and HUD available", async () => {
  const error = await mocks.loadScene!().catch((failure: unknown) => failure);
  expect(error).toBeInstanceOf(Error);
  expect((error as Error).cause).toEqual(new Error("Failed to fetch dynamically imported module"));
  type BoundaryProps = { children: ReactNode };
  type BoundaryState = Record<string, unknown>;
  const scene = App().props.children[0] as ReactElement<BoundaryProps>;
  const boundary = scene.type as ComponentClass<BoundaryProps, BoundaryState> & {
    getDerivedStateFromError?(error: Error): BoundaryState;
  };
  expect(boundary.prototype?.isReactComponent).toBeDefined();
  const instance = new boundary(scene.props) as Component<BoundaryProps, BoundaryState>;
  instance.state = { ...instance.state, ...boundary.getDerivedStateFromError?.(error as Error) };
  instance.componentDidCatch?.(error as Error, { componentStack: "" });
  expect(instance.render()).toBeNull();

  const children = App().props.children;
  const view = children[0];
  const hud = children.find((c: ReactElement) => c?.type === Hud);
  expect(view.type).toBe(FlatView);
  expect(hud.type).toBe(Hud);
  expect(hud.props.webgl).toBe(false);
  expect(mocks.setView).toHaveBeenCalledWith("flat");
  expect(mocks.setLid).toHaveBeenCalledWith(true);
});
