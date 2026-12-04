import { defineConfig, devices } from "@playwright/test";

const publicFixture = process.env.PUBLIC_BROWSER_E2E === "1" || process.env.PUBLIC_ERASURE_E2E === "1";
if (publicFixture && process.env.VITE_PUBLIC_ROOMS !== "true") {
  throw new Error("Set VITE_PUBLIC_ROOMS=true and start the local public-room fixture before running its browser tests");
}
const PORT = Number(process.env.E2E_PORT ?? (publicFixture ? 9010 : 8899));
const baseURL = `http://${publicFixture ? "localhost" : "127.0.0.1"}:${PORT}`;
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 45_000,
  fullyParallel: false,
  reporter: [["list"]],
  use: {
    baseURL,
  },
  projects: [
    {
      name: "chromium",
      // Chromium-only flags: software WebGL so 3D tests run on GPU-less CI machines.
      use: { ...devices["Desktop Chrome"], launchOptions: { args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] } },
    },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
  ],
  // The dormant public room suites supply their own Node/Convex fixture.
  // The shipped private flows use Wrangler and real local Durable Objects.
  webServer: publicFixture ? undefined : {
    command: `${process.env.E2E_PREBUILT === "1" ? "" : "npm run build && "}npx wrangler dev --local --env test --ip 127.0.0.1 --port ${PORT} --inspector-port 0 --persist-to .wrangler/e2e/${PORT} --show-interactive-dev-session=false`,
    url: `${baseURL}/health`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
