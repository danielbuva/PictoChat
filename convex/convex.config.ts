import { defineApp } from "convex/server";
import { v } from "convex/values";
import rateLimiter from "@convex-dev/rate-limiter/convex.config.js";

const app = defineApp({
  env: {
    GITHUB_ISSUES_TOKEN: v.optional(v.string()),
    FEEDBACK_SECRET: v.optional(v.string()),
    FEEDBACK_PREVIEW_SECRET: v.optional(v.string()),
    FEEDBACK_PREVIEW_EXPIRES_AT: v.optional(v.string()),
    RELAY_SECRET: v.optional(v.string()),
  },
});
app.use(rateLimiter);
export default app;
