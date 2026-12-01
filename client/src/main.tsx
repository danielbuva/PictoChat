import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { system } from "./os/System";
import { BootApp } from "./os/apps/BootApp";
import { MenuApp } from "./os/apps/MenuApp";
import { SettingsApp } from "./os/apps/SettingsApp";
import { PictoChatApp } from "./apps/pictochat/PictoChatApp";
import { attachKeyboard } from "./input/keyboard";
import { getNet } from "./apps/pictochat/session";
import "./styles.css";

system.register("boot", () => new BootApp());
system.register("menu", () => new MenuApp());
system.register("settings", () => new SettingsApp());
system.register("pictochat", () => new PictoChatApp());
attachKeyboard(system);

// Test/debug hook (used by Playwright e2e). Exposes the virtual console only.
(window as any).__pictochat = { system, getNet };

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
