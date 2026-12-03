import { defineConfig, devices } from "@playwright/test";

const publicFixture = process.env.PUBLIC_BROWSER_E2E === "1" || process.env.PUBLIC_ERASURE_E2E === "1";
if (publicFixture && process.env.VITE_PUBLIC_ROOMS !== "true") {
  throw new Error("Set VITE_PUBLIC_ROOMS=true and start the local public-room fixture before running its browser tests");
}
const PORT = Number(process.env.E2E_PORT ?? (publicFixture ? 9010 : 8899));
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
  // The public-room and erasure suites need a deliberately prestarted relay and local backend.
  // The ordinary suite can still build and start the server without either.
  webServer: publicFixture ? undefined : {
    command: `${process.env.E2E_PREBUILT === "1" ? "" : "npm run build && "}PORT=${PORT} npm start`,
    url: `http://localhost:${PORT}/health`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
