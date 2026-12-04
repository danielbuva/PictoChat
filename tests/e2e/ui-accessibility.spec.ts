import { expect, test } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("pictochat:v1", JSON.stringify({ version: 4, state: { view: "flat" } }));
  });
});

test("appearance radios use the arrow keys without operating the virtual D-pad", async ({ page }) => {
  await page.goto("/?s=A11Y234");
  const group = page.getByRole("radiogroup", { name: "Appearance" });
  const system = group.getByRole("radio", { name: "System", exact: true });
  const dark = group.getByRole("radio", { name: "Dark", exact: true });
  await expect(system).toHaveAttribute("tabindex", "0");

  await page.evaluate(() => {
    const debug = (window as any).__pictochat;
    debug.auditButtons = [];
    const previous = debug.system.button.bind(debug.system);
    debug.system.button = (...args: unknown[]) => { debug.auditButtons.push(args.slice(0, 2)); previous(...args); };
  });
  const events = () => page.evaluate(() => (window as any).__pictochat.auditButtons);
  await system.press("ArrowLeft");
  await expect(dark).toBeFocused();
  await expect(dark).toBeChecked();
  await expect(system).toHaveAttribute("tabindex", "-1");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  expect(await events()).toEqual([]);

  await dark.evaluate((button) => button.blur());
  await page.keyboard.press("ArrowRight");
  expect(await events()).toEqual([["RIGHT", true], ["RIGHT", false]]);
});

test("dismissing a keyboard-opened invitation restores focus to its trigger", async ({ page }) => {
  await page.goto("/?s=A11Y234");
  const trigger = page.getByRole("button", { name: "Invite a friend", exact: true });
  await trigger.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Private room invitations" });
  await expect(dialog.getByRole("button", { name: "Close", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test("the feedback diagnostic preview can be reached and scrolled by keyboard", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.route("**/api/feedback/prepare", (route) => route.fulfill({ json: { available: true, challenge: "local-audit" } }));
  await page.goto("/?s=A11Y234");
  const trigger = page.getByRole("button", { name: "Feedback", exact: true });
  await trigger.press("Enter");
  const panel = page.getByRole("dialog", { name: "Feedback" });
  await panel.getByRole("checkbox", { name: "Include diagnostics" }).press("Space");
  const preview = panel.getByRole("region", { name: "Diagnostic preview" });
  await expect(preview).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(preview).toBeFocused();
  await expect(preview).toHaveCSS("outline-width", "2px");
  await page.keyboard.press("PageDown");
  await expect.poll(() => preview.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
});
