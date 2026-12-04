import { expect, test } from "@playwright/test";
import { checkRelease } from "../../scripts/check-release.mjs";
import { useShortTextSpacing } from "./helpers";

test("the local production package serves one safe, private-only release", async ({ baseURL }) => {
  const report = await checkRelease(baseURL!, { loopback: true, expectPrivateOnly: true });
  expect(report).toMatchObject({
    relay: "durable-object",
    privateChat: "passed",
    originRejections: "passed",
    publicRoomsClosed: "passed",
    hostedFeedbackClosed: "passed",
  });
});

for (const theme of ["light", "dark"] as const) {
  test(`legal pages reflow with enlarged text spacing in ${theme} mode`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await useShortTextSpacing(page, "**/legal/legal.css");
    for (const [path, heading] of [
      ["/legal/privacy.html", "Privacy"],
      ["/legal/terms.html", "Terms and community rules"],
      ["/licenses/index.html", "Licences and attribution"],
    ]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { name: heading, level: 1 })).toBeVisible();
      await expect(page.locator("main > p").first()).toHaveCSS("line-height", "24px");
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
    }
  });
}
