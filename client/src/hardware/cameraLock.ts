import { create } from "zustand";

// The toolbar and the canvas use separate React roots. Read and apply the
// lock in the same turn so a following pointer never sees the old state.
export const useCameraLock = create<{ locked: boolean; toggle(): void }>(set => ({
  locked: false,
  toggle: () => set(({ locked }) => ({ locked: !locked })),
}));
