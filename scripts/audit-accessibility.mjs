import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium, webkit } from "playwright";
import { setConsoleMenu } from "./scene-benchmark.mjs";

const axeVersion = "4.11.0";
if (!process.env.AXE_SOURCE) throw new Error(`Set AXE_SOURCE to the axe.min.js file from axe-core ${axeVersion}.`);
const axeSource = await readFile(process.env.AXE_SOURCE, "utf8");
const url = `http://127.0.0.1:${process.env.E2E_PORT ?? 9018}`;
const tags = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const desktop = { width: 1280, height: 800 };
const mobile = { width: 320, height: 568 };
const game = resolve("tests/fixtures/roms/dist/dual-screen-input.nds");

async function audit(page, browser, theme, viewport, state) {
  if (!await page.evaluate(() => Boolean(window.axe))) await page.evaluate(axeSource);
  const results = await page.evaluate(async (runOnly) => {
    const result = await window.axe.run({ runOnly });
    const findings = (rules) => rules.map((rule) => ({ id: rule.id, nodes: rule.nodes.map((node) => ({
      target: node.target, detail: node.failureSummary, messages: node.any.map(({ message }) => message),
    })) }));
    return { axe: window.axe.version, violations: findings(result.violations), review: findings(result.incomplete),
      passed: result.passes.length, inapplicable: result.inapplicable.length };
  }, tags);
  if (results.axe !== axeVersion) throw new Error(`Expected axe-core ${axeVersion}, received ${results.axe}.`);
  if (results.violations.length) process.exitCode = 1;
  console.log(JSON.stringify({ browser, theme, viewport, state, ...results }));
}

async function open(browser, theme, viewport, view = "flat", configured = true) {
  const session = `AUDIT${randomBytes(8).toString("hex")}`;
  const context = await browser.newContext({ viewport, colorScheme: theme, reducedMotion: "reduce", hasTouch: viewport === mobile });
  const page = await context.newPage();
  await page.addInitScript(({ view, appearance, configured }) => {
    localStorage.setItem("dualscreen:v1", JSON.stringify({ version: 4, state: { view, appearance, profile: {
      nickname: "Audit", color: 3, message: "", configured, birthMonth: 1, birthDay: 1,
    } } }));
    localStorage.setItem("dualscreen:graphics", JSON.stringify({ preset: "low", overrides: {} }));
  }, { view, appearance: theme, configured });
  await page.goto(`${url}/?s=${session}`);
  await page.getByTestId("side-menu-toggle").waitFor();
  return { context, page, session };
}

async function close(page, name) {
  await page.keyboard.press("Escape");
  await page.getByRole("dialog", { name, exact: true }).waitFor({ state: "hidden" });
}

for (const [name, engine] of [["chromium", chromium], ["webkit", webkit]]) {
  const browser = await engine.launch({ args: name === "chromium" ? ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] : [] });
  try {
    for (const theme of ["light", "dark"]) for (const viewport of [desktop, mobile]) {
      const { context, page, session } = await open(browser, theme, viewport);
      const scan = (state) => audit(page, name, theme, viewport, state);
      try {
        await scan("Flat shell with collapsed menu");
        await setConsoleMenu(page, true);
        await page.getByRole("group", { name: "Console model" }).waitFor();
        await scan("Expanded console menu");
        await page.getByTestId("power-on").press("Enter");
        await page.getByTestId("power-on").waitFor({ state: "hidden" });
        await page.getByRole("button", { name: "System controls", exact: true }).press("Enter");
        await page.getByRole("slider", { name: "Screen brightness" }).waitFor();
        await scan("System controls");
        await close(page, "System controls");
        await setConsoleMenu(page, true);
        await page.getByTestId("games-chip").press("Enter");
        await page.getByTestId("games-file").setInputFiles(game);
        await page.getByTestId("games-card").waitFor();
        await page.getByRole("button", { name: "More", exact: true }).or(page.locator(".games-more summary")).click();
        await scan("Games with an imported card and More expanded");
        await page.getByRole("button", { name: "Controls", exact: true }).press("Enter");
        await page.getByRole("heading", { name: "Controls", exact: true }).waitFor();
        await scan("Controller and keyboard mappings");
        await close(page, "Controls");
        await close(page, "Your game cards");
        await page.getByRole("button", { name: "Invite a friend", exact: true }).press("Enter");
        await page.getByRole("button", { name: "Show QR code", exact: true }).press("Enter");
        await page.getByRole("img", { name: "QR code for this invitation link" }).waitFor();
        await scan("Private invitations with QR code");
        await page.getByRole("button", { name: "Join Room A on this console" }).press("Enter");
        await page.getByRole("dialog", { name: "Private room invitations", exact: true }).waitFor({ state: "hidden" });
        await page.waitForFunction(() => window.__dualscreen?.getNet()?.room === 0);
        await page.getByRole("button", { name: "Chat controls", exact: true }).press("Enter");
        await page.getByRole("log", { name: "Messages" }).waitFor();
        await scan("Private chat controls and message log");
        await close(page, "Chat controls");
        await page.getByRole("button", { name: "Feedback", exact: true }).click();
        await page.getByLabel("Include diagnostics").check();
        await page.getByTestId("feedback-preview").waitFor();
        await page.getByRole("button", { name: "Download report", exact: true }).waitFor();
        await scan("Local feedback with diagnostic preview");
        await close(page, "Feedback");
        await page.goto(`${url}/?s=${session}&r=B`);
        await page.getByRole("dialog", { name: "PictureChat invitation", exact: true }).waitFor();
        await scan("Incoming private invitation");
      } finally {
        await context.close();
      }
    }
    for (const theme of ["light", "dark"]) {
      const { context, page } = await open(browser, theme, mobile, "flat", false);
      const scan = (state) => audit(page, name, theme, mobile, state);
      try {
        await setConsoleMenu(page, true);
        await page.getByTestId("power-on").press("Enter");
        await setConsoleMenu(page, true);
        await page.getByRole("button", { name: "Console setup", exact: true }).press("Enter");
        await page.getByRole("button", { name: "Continue", exact: true }).waitFor();
        await scan("First-boot notice");
        await page.getByRole("button", { name: "Continue", exact: true }).press("Enter");
        const nickname = page.getByRole("textbox", { name: "Nickname (required)", exact: true });
        await nickname.fill("");
        await page.waitForFunction(() => window.__dualscreen?.system.transitioning === false);
        await page.getByRole("button", { name: "Finish setup", exact: true }).press("Enter");
        await page.getByRole("alert").filter({ hasText: /Enter a nickname/ }).waitFor();
        await scan("First-boot profile with nickname error");
        for (const [path, heading] of [
          ["/legal/privacy.html", "Privacy"],
          ["/legal/terms.html", "Terms and community rules"],
          ["/licenses/index.html", "Licences and attribution"],
        ]) {
          await page.goto(`${url}${path}`);
          await page.getByRole("heading", { name: heading, exact: true }).waitFor();
          await scan(heading);
        }
      } finally {
        await context.close();
      }
    }
    {
      const { context, page } = await open(browser, "dark", desktop, "3d");
      try {
        await page.locator(".startup-scene.live").waitFor({ timeout: 60_000 });
        await setConsoleMenu(page, true);
        await page.getByRole("button", { name: "Graphics", exact: true }).press("Enter");
        await page.getByRole("combobox", { name: "Model detail", exact: true }).waitFor();
        await audit(page, name, "dark", desktop, "3D graphics settings");
        await close(page, "Graphics");
        await page.getByRole("button", { name: "Accessories", exact: true }).press("Enter");
        await page.getByRole("button", { name: "Photograph console", exact: true }).press("Enter");
        await page.getByRole("button", { name: "Take photo", exact: true }).waitFor();
        await audit(page, name, "dark", desktop, "3D photography controls");
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
}
