import { describe, expect, it } from "vitest";
import { homebrewGames } from "../../../client/src/library/homebrew";

describe("homebrew catalog", () => {
  it("has distinct titles, complete credits and licenses, and HTTPS-only links", () => {
    expect(homebrewGames.length).toBeGreaterThan(0);
    const titles = new Set<string>();
    for (const { title, author, description, license, url, companion } of homebrewGames) {
      for (const field of [title, author, description, license]) expect(field.trim()).not.toBe("");
      expect(titles.has(title)).toBe(false);
      titles.add(title);
      for (const href of companion ? [url, companion.url] : [url]) {
        const destination = new URL(href);
        expect(destination.protocol).toBe("https:");
        expect(destination.username).toBe("");
        expect(destination.password).toBe("");
      }
    }
    expect(homebrewGames.find(game => game.title === "Doom + Freedoom")?.companion?.title).toBe("Freedoom");
  });
});
