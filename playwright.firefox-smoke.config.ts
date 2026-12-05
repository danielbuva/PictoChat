import { defineConfig, devices } from "@playwright/test";
import config from "./playwright.config";

export default defineConfig({
  ...config,
  projects: [{ name: "firefox", use: { ...devices["Desktop Firefox"] } }],
  workers: 1,
});
