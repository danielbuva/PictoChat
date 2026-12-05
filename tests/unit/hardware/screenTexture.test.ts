import * as THREE from "three";
import { afterEach, expect, it, vi } from "vitest";
import { Screen } from "../../../client/src/screens/Screen";

afterEach(() => vi.unstubAllGlobals());

it("disposes LCD texture listeners on teardown and recreates the texture from the same canvas", () => {
  vi.stubGlobal("document", { createElement: () => ({ dataset: {}, getContext: () => ({ fillRect() {} }) }) });
  const screen = new Screen("top");
  const { texture, dispose } = screen.enableTexture(THREE);
  // Three's texture manager registers a dispose listener on upload.
  const releaseRendererTexture = vi.fn(() => texture.removeEventListener("dispose", releaseRendererTexture));
  texture.addEventListener("dispose", releaseRendererTexture);
  const before = texture.version;
  screen.present();
  expect(texture.version).toBe(before + 1);

  dispose();
  expect(releaseRendererTexture).toHaveBeenCalledOnce();
  const next = screen.enableTexture(THREE);
  expect(next.texture).not.toBe(texture);
  expect(next.texture.image).toBe(screen.canvas);
  screen.present();
  expect(texture.version).toBe(before + 1);
  next.dispose();
});
