/**
 * Frame pacing for an emulator loop that is driven by wall-clock time
 * (a timer in a worker or on the main thread). Pure, so it is unit-tested.
 *
 * `speed` 1 = real hardware rate; 0 = unthrottled (run as fast as possible).
 */
import { DS_FPS } from "./types";

export interface PaceDecision {
  /** Frames to emulate now. The last one should be drawn, earlier ones may skip drawing. */
  run: number;
  /** Frames abandoned because we fell too far behind (not emulated). */
  dropped: number;
  /** Milliseconds until the next frame is due (for scheduling the next tick). */
  waitMs: number;
}

export class Pacer {
  private origin = 0;
  private done = 0;
  private started = false;

  constructor(
    public speed = 1,
    /** Max frames to catch up in one tick before giving up on real time. */
    public maxCatchUp = 3,
    public fps = DS_FPS,
    /**
     * Start a frame up to this many ms before it is due, so a slightly late
     * timer wake-up does not push two frames into one tick (one of which would
     * then not be presented). The long-run rate is unchanged.
     */
    public leadMs = 0,
  ) {}

  reset(now: number) {
    this.origin = now;
    this.done = 0;
    this.started = true;
  }

  decide(now: number): PaceDecision {
    if (!this.started) this.reset(now);
    if (this.speed <= 0) return { run: 1, dropped: 0, waitMs: 0 };
    const frameMs = 1000 / (this.fps * this.speed);
    const due = Math.floor((now + this.leadMs - this.origin) / frameMs) + 1 - this.done;
    let run = Math.max(0, due);
    let dropped = 0;
    if (run > this.maxCatchUp) {
      dropped = run - this.maxCatchUp;
      run = this.maxCatchUp;
      this.done += dropped; // re-anchor: skip the backlog instead of fast-forwarding
    }
    this.done += run;
    return { run, dropped, waitMs: this.msUntilNext(now) };
  }

  /** Milliseconds from `now` until the next frame should start (lead included). */
  msUntilNext(now: number): number {
    if (this.speed <= 0) return 0;
    const frameMs = 1000 / (this.fps * this.speed);
    return Math.max(0, this.origin + this.done * frameMs - this.leadMs - now);
  }
}
