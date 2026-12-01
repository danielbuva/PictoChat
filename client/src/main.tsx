import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { system } from "./os/System";
import { BootApp } from "./os/apps/BootApp";
import { createSystemMenu } from "./os/apps/MenuApp";
import { SettingsApp } from "./os/apps/SettingsApp";
import { DownloadPlayApp } from "./os/apps/DownloadPlayApp";
import { CardErrorApp } from "./os/apps/CardErrorApp";
import { PictoChatApp } from "./apps/pictochat/PictoChatApp";
import { attachKeyboard } from "./input/keyboard";
import { currentNet, getNet } from "./apps/pictochat/session";
import { useLibrary } from "./library/useLibrary";
import "./styles.css";

system.register("boot", () => new BootApp());
system.register("menu", createSystemMenu);
system.register("settings", () => new SettingsApp("settings"));
system.register("setup", () => new SettingsApp("setup"));
system.register("alarm", () => new SettingsApp("alarm"));
system.register("download", () => new DownloadPlayApp());
system.register("pictochat", () => new PictoChatApp());
system.register("card-error", () => new CardErrorApp());
attachKeyboard(system);

// Test/debug hook (used by Playwright e2e). Exposes the virtual console only.
(window as any).__pictochat = { system, getNet, currentNet, library: useLibrary };

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
