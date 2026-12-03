import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 8899);
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 45_000,
  fullyParallel: false,
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}`,
  },
  projects: [
    {
      name: "chromium",
      // Chromium-only flags: software WebGL so 3D tests run on GPU-less CI machines.
      use: { ...devices["Desktop Chrome"], launchOptions: { args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] } },
    },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
  ],
  // Production build served by the real server: what users get.
  webServer: {
    command: `${process.env.E2E_PREBUILT === "1" ? "" : "npm run build && "}PORT=${PORT} npm start`,
    url: `http://localhost:${PORT}/health`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
