import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/unit/**/*.test.ts", "client/src/**/*.test.ts"],
    environment: "node",
  },
});
