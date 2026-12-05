import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

class TestAudioContext {
  static instances: TestAudioContext[] = [];
  state: AudioContextState = "suspended";
  currentTime = 0;
  destination = {};
  onstatechange: (() => void) | null = null;
  resume = vi.fn((): Promise<void> => new Promise(() => {}));
  start = vi.fn();
  gain = { value: 0, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() };
  createGain = () => ({ gain: this.gain, connect() {}, disconnect() {} });
  createOscillator = () => ({ frequency: { value: 0 }, connect() {}, start: this.start, stop() {} });

  constructor() {
    TestAudioContext.instances.push(this);
  }

  setState(state: AudioContextState) {
    this.state = state;
    this.onstatechange?.();
  }
}

const gesture = (type: string) => Object.defineProperty(new Event(type), "isTrusted", { value: true });
let target: EventTarget;
const audioSession = { type: "auto" };

beforeEach(() => {
  vi.resetModules();
  TestAudioContext.instances = [];
  audioSession.type = "auto";
  target = new EventTarget();
  vi.stubGlobal("window", target);
  vi.stubGlobal("AudioContext", TestAudioContext);
  vi.stubGlobal("navigator", { audioSession });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("page audio unlock", () => {
  it("creates no context for startup sounds or synthetic input", async () => {
    const sound = await import("../../client/src/os/sound");
    const dispose = sound.installAudioUnlock();
    sound.sfx("boot");
    target.dispatchEvent(new Event("pointerdown"));
    expect(TestAudioContext.instances).toHaveLength(0);
    expect(sound.audioRunning()).toBe(false);
    expect(audioSession.type).toBe("auto");
    dispose();
  });

  it("retries within touch release after a blocked pointerdown and can rearm after suspension", async () => {
    const sound = await import("../../client/src/os/sound");
    const add = vi.spyOn(target, "addEventListener");
    const dispose = sound.installAudioUnlock();
    expect(add).toHaveBeenCalledWith("pointerdown", expect.any(Function), expect.objectContaining({ capture: true }));

    target.dispatchEvent(gesture("pointerdown"));
    const [ctx] = TestAudioContext.instances;
    expect(ctx.resume).toHaveBeenCalledTimes(1);
    expect(sound.audioRunning()).toBe(false);
    expect(audioSession.type).toBe("playback");

    // The first resume can stay pending when pointerdown wasn't activating.
    target.dispatchEvent(gesture("touchend"));
    expect(ctx.resume).toHaveBeenCalledTimes(2);
    expect(TestAudioContext.instances).toHaveLength(1);
    ctx.setState("running");
    expect(sound.audioRunning()).toBe(true);
    dispose();

    ctx.setState("suspended");
    target.dispatchEvent(gesture("touchend"));
    expect(ctx.resume).toHaveBeenCalledTimes(2);
    const disposeRetry = sound.installAudioUnlock();
    ctx.resume.mockRejectedValueOnce(new DOMException("Blocked", "NotAllowedError"));
    target.dispatchEvent(gesture("keydown"));
    await Promise.resolve();
    expect(ctx.resume).toHaveBeenCalledTimes(3);
    expect(sound.audioRunning()).toBe(false);
    target.dispatchEvent(gesture("click"));
    expect(ctx.resume).toHaveBeenCalledTimes(4);
    expect(sound.getAudioContext()).toBe(ctx);
    disposeRetry();
  });

  it("plays the first cue on a prompt resume, but discards stale cues and respects mute", async () => {
    const sound = await import("../../client/src/os/sound");
    const now = vi.spyOn(performance, "now").mockReturnValue(0);
    sound.unlockAudio(gesture("pointerdown"));
    const [ctx] = TestAudioContext.instances;

    sound.sfx("tap");
    expect(ctx.start).not.toHaveBeenCalled();
    now.mockReturnValue(33);
    ctx.setState("running");
    expect(ctx.start).toHaveBeenCalledTimes(1);

    ctx.setState("suspended");
    sound.unlockAudio(gesture("touchend"));
    sound.sfx("tap");
    now.mockReturnValue(1000);
    ctx.setState("running");
    expect(ctx.start).toHaveBeenCalledTimes(1);

    sound.setVolume(0);
    sound.sfx("tap");
    expect(ctx.start).toHaveBeenCalledTimes(1);
  });
});
