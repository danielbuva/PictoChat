import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App, { preloadSavedScene, prepareReturningScene } from "./App";
import { system } from "./os/System";
import { BootApp } from "./os/apps/BootApp";
import { createSystemMenu } from "./os/apps/MenuApp";
import { SettingsApp } from "./os/apps/SettingsApp";
import { DownloadPlayApp } from "./os/apps/DownloadPlayApp";
import { CardErrorApp } from "./os/apps/CardErrorApp";
import { PictureChatApp } from "./apps/picturechat/PictureChatApp";
import { attachKeyboard } from "./input/keyboard";
import { currentNet, getNet } from "./apps/picturechat/session";
import { useLibrary } from "./library/useLibrary";
import { createGameApp } from "./apps/game";
import { getLibrary } from "./library";
import { openDeviceSession } from "./device/session";
import { scheduleWebAnalytics } from "./analytics/webAnalytics";
import { traceEnabled } from "./debug/traceToggle";
import "./styles.css";

// Sample each production page once, without retaining the sample decision or a device ID.
if (import.meta.env.PROD && location.origin === "https://dualscreen.space" && Math.random() < 0.05) {
  void import("./diagnostics/report").then(({ registerDiagnosticReports }) => registerDiagnosticReports()).catch(() => {});
}
const initialWebGL = prepareReturningScene();

system.register("boot", (model) => new BootApp(model));
system.register("menu", createSystemMenu);
system.register("settings", (model) => new SettingsApp("settings", model));
system.register("setup", (model) => new SettingsApp("setup", model));
system.register("alarm", (model) => new SettingsApp("alarm", model));
system.register("download", () => new DownloadPlayApp());
system.register("picturechat", () => new PictureChatApp());
system.register("card-error", () => new CardErrorApp());
system.register("game", createGameApp);

// Test/debug hook (used by Playwright e2e). Exposes the virtual console only.
(window as any).__dualscreen = { system, getNet, currentNet, library: useLibrary, getLibrary, get app() { return system.activeApp; } };
if (import.meta.env.VITE_SCENE_HOOK) (window as any).__checkGeometryWorker = async (model: unknown, source: unknown) => {
  const { checkGeometryWorker } = await import("./hardware/models/checkGeometryWorker");
  return checkGeometryWorker(model as Parameters<typeof checkGeometryWorker>[0], source as Parameters<typeof checkGeometryWorker>[1]);
};
// Developer tap/drag trace: ?trace=on turns it on for this browser, ?trace=off (or its × button) turns it off.
if (traceEnabled()) void import("./debug/trace").then(({ installTrace }) => installTrace({ system, currentNet }));
// Dev-only emulator hook for the benchmark harness (scripts/emu-bench); not in production builds.
if (import.meta.env.DEV) void import("./emu/dev").then((m) => m.installEmuDev(system));

const root = createRoot(document.getElementById("root")!);
openDeviceSession(() => {
  preloadSavedScene(initialWebGL);
  attachKeyboard(system);
  root.render(<StrictMode><App initialWebGL={initialWebGL} /></StrictMode>);
  if (import.meta.env.PROD && import.meta.env.VITE_CLOUDFLARE_WEB_ANALYTICS_TOKEN) scheduleWebAnalytics();
}, async (canClear) => {
  try {
    const { default: Recovery } = await import("./ui/DeviceResetRecovery");
    await new Promise<void>((complete) => root.render(<Recovery complete={complete} canClear={canClear} />));
  } catch {
    root.render(<p role="alert">Reconnect and reload to finish erasing device data.</p>);
  }
});
