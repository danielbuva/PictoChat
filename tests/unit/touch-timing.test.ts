import * as THREE from "three";
import { afterEach, expect, it, vi } from "vitest";
import { attachTouchBridge } from "../../client/src/input/touchBridge";
import { system } from "../../client/src/os/System";
import { FlatView } from "../../client/src/ui/FlatView";

vi.mock("../../client/src/os/System", () => ({ system: { touch: vi.fn(), flushTouch: vi.fn(), screens: {} } }));

class TouchSurface extends EventTarget {
  getBoundingClientRect() { return { left: 0, top: 0, width: 256, height: 192 }; }
  getContext() { return null; }
  setPointerCapture() {}
  hasPointerCapture() { return false; }
}

let canvas: TouchSurface;
let effects: (() => (() => void))[];
vi.mock("react", async (original) => ({
  ...await original<typeof import("react")>(),
  useRef: () => ({ current: canvas }),
  useEffect: (effect: () => (() => void)) => effects.push(effect),
}));

afterEach(() => vi.unstubAllGlobals());

it.each(["flat", "3D"])("forwards each %s pointer sample timestamp to the console", (view) => {
  canvas = new TouchSurface();
  vi.mocked(system.touch).mockClear();
  let detach: () => void;
  if (view === "flat") {
    vi.stubGlobal("requestAnimationFrame", () => 1);
    vi.stubGlobal("cancelAnimationFrame", () => {});
    effects = [];
    FlatView();
    const cleanups = effects.map((effect) => effect());
    detach = () => cleanups.reverse().forEach((cleanup) => cleanup());
  } else {
    const camera = new THREE.OrthographicCamera(-128, 128, 96, -96, 0.1, 100);
    camera.position.z = 5;
    camera.updateMatrixWorld();
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(256, 192));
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
    const event = Object.assign(new Event(type), { pointerId: 1, clientX, clientY: 115, button: 0,
      getCoalescedEvents: () => coalesced });
    Object.defineProperty(event, "timeStamp", { value: timeStamp });
    canvas.dispatchEvent(event);
  };
  try {
    dispatch("pointerdown", 128, 10);
    dispatch("pointermove", 88, 120, [sample(108, 60), sample(88, 110)]);
    dispatch("pointerup", 88, 128);
    expect(vi.mocked(system.touch).mock.calls.map(([event]) => [event.phase, event.timeStamp])).toEqual([
      ["down", 10], ["move", 60], ["move", 110], ["up", 128],
    ]);
  } finally {
    detach();
  }
});
