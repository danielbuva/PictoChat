import * as THREE from "three";
import { afterEach, expect, it, vi } from "vitest";
import { attachTouchBridge, frontmostVisible } from "../../client/src/input/touchBridge";
import type { Orientation } from "../../client/src/orientation";
import { system } from "../../client/src/os/System";
import { FlatView } from "../../client/src/ui/FlatView";

vi.mock("../../client/src/os/System", () => ({ system: { touch: vi.fn(), flushTouch: vi.fn(), power: "off", setDisplayedModel: vi.fn(), screens: {} } }));
vi.mock("../../client/src/store/profile", () => ({ useStore: (select: (state: { orientation: Orientation; hardware: { model: "lite" } }) => unknown) =>
  select({ orientation: "normal", hardware: { model: "lite" } }),
}));

class TouchSurface extends EventTarget {
  getBoundingClientRect() { return { left: 0, top: 0, width: 256, height: 192 }; }
  getContext() { return null; }
  setPointerCapture() {}
  hasPointerCapture() { return false; }
}

let canvas: TouchSurface;
let effects: (() => (() => void) | undefined)[];
vi.mock("react", async (original) => ({
  ...await original<typeof import("react")>(),
  useRef: (initial: unknown) => ({ current: initial instanceof Map ? initial : canvas }),
  useCallback: (callback: unknown) => callback,
  useState: (initial: unknown) => [initial, vi.fn()],
  useSyncExternalStore: (_subscribe: unknown, read: () => unknown) => read(),
  useEffect: (effect: () => (() => void)) => effects.push(effect),
  useLayoutEffect: (effect: () => (() => void) | undefined) => effects.push(effect),
}));

afterEach(() => vi.unstubAllGlobals());

it.each([
  { view: "flat", yaw: 0 },
  { view: "3D normal", yaw: 0 },
  { view: "3D book-right", yaw: Math.PI / 2 },
  { view: "3D book-left", yaw: -Math.PI / 2 },
])("forwards each $view pointer sample with its coordinates and timestamp", ({ view, yaw }) => {
  canvas = new TouchSurface();
  vi.mocked(system.touch).mockClear();
  let detach: () => void;
  if (view === "flat") {
    vi.stubGlobal("document", { querySelector: () => null });
    vi.stubGlobal("window", new EventTarget());
    vi.stubGlobal("requestAnimationFrame", () => 1);
    vi.stubGlobal("cancelAnimationFrame", () => {});
    effects = [];
    FlatView();
    const cleanups = effects.map((effect) => effect());
    detach = () => cleanups.reverse().forEach((cleanup) => cleanup?.());
  } else {
    const camera = new THREE.OrthographicCamera(-128, 128, 96, -96, 0.1, 100);
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(256, 192));
    camera.position.z = 5;
    if (yaw) {
      const console = new THREE.Group();
      console.rotation.y = yaw;
      screen.rotation.x = -Math.PI / 2;
      console.add(screen);
      console.updateMatrixWorld(true);
      camera.position.set(0, 5, 0);
      camera.up.set(0, 0, -1);
      camera.lookAt(0, 0, 0);
    }
    camera.updateMatrixWorld();
    const unlisten = attachTouchBridge({
      canvas: canvas as unknown as HTMLCanvasElement, camera: () => camera, screen: () => screen,
      system, size: () => ({ w: 256, h: 192 }),
    });
    detach = () => {
      unlisten();
      screen.geometry.dispose();
    };
  }

  const sample = (clientX: number, timeStamp: number) => ({ clientX, clientY: 115, timeStamp });
  const dispatch = (type: string, clientX: number, timeStamp: number, coalesced?: ReturnType<typeof sample>[]) => {
    const event = Object.assign(new Event(type), { pointerId: 1, pointerType: "touch", clientX, clientY: 115, button: 0,
      getCoalescedEvents: () => coalesced });
    Object.defineProperty(event, "timeStamp", { value: timeStamp });
    canvas.dispatchEvent(event);
  };
  const nativeTouch = (type: string) => canvas.dispatchEvent(new Event(type, { cancelable: true }));
  try {
    expect(nativeTouch("touchmove")).toBe(true);
    dispatch("pointerdown", 128, 10);
    expect(nativeTouch("touchstart")).toBe(false);
    expect(nativeTouch("touchmove")).toBe(false);
    dispatch("pointermove", 88, 120, [sample(108, 60), sample(88, 110)]);
    dispatch("pointerup", 88, 128);
    expect(nativeTouch("touchmove")).toBe(true);
    const phases = [["down", 10], ["move", 60], ["move", 110], ["up", 128]];
    const pixels = [128, 108, 88, 88].map((x) => yaw > 0 ? [109, x - 32] : yaw < 0 ? [147, 224 - x] : [x, 115]);
    expect(vi.mocked(system.touch).mock.calls.map(([event]) => [event.phase, event.timeStamp, Math.round(event.x), Math.round(event.y)]))
      .toEqual(phases.map((phase, index) => [...phase, ...pixels[index]]));
  } finally {
    detach();
  }
});

it("picks the nearest exposed control and skips meshes beneath a hidden ancestor", () => {
  const body = new THREE.Group();
  const cover = new THREE.Group();
  const rocker = new THREE.Mesh(new THREE.PlaneGeometry());
  const blocker = rocker.clone();
  cover.add(blocker);
  cover.position.z = 1;
  body.add(cover, rocker);
  body.updateMatrixWorld(true);
  const ray = new THREE.Raycaster(new THREE.Vector3(0, 0, 3), new THREE.Vector3(0, 0, -1));
  expect(frontmostVisible(ray, body)).toBe(blocker);
  cover.visible = false;
  expect(frontmostVisible(ray, body)).toBe(rocker);
  body.visible = false;
  expect(frontmostVisible(ray, body)).toBeUndefined();
  rocker.geometry.dispose();
});
