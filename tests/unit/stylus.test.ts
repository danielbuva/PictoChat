import { expect, it, vi } from "vitest";
import { registerStylus, stylusRemoved, subscribeStylus, toggleStylus } from "../../client/src/hardware/stylus";

it("exposes the active model’s stylus and ignores a retired model’s updates", () => {
  const change = vi.fn();
  const unsubscribe = subscribeStylus(change);
  let removed = false;
  const first = registerStylus({ removed: () => removed, toggle: () => {
    removed = !removed;
    first.changed();
  } });
  const secondToggle = vi.fn();
  try {
    expect(stylusRemoved()).toBe(false);
    toggleStylus();
    expect(stylusRemoved()).toBe(true);
    expect(change).toHaveBeenCalledTimes(2);

    const second = registerStylus({ removed: () => false, toggle: secondToggle });
    try {
      first.changed();
      first.dispose();
      expect(change).toHaveBeenCalledTimes(3);
      expect(stylusRemoved()).toBe(false);
      toggleStylus();
      expect(secondToggle).toHaveBeenCalledOnce();
    } finally {
      second.dispose();
    }
    expect(stylusRemoved()).toBeUndefined();
    expect(change).toHaveBeenCalledTimes(4);
  } finally {
    first.dispose();
    unsubscribe();
  }
});
