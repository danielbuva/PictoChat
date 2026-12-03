import { RateLimiter } from "@convex-dev/rate-limiter";
import { components } from "../_generated/api";
import { HOUR, MINUTE } from "./policy";

export const limits = new RateLimiter(components.rateLimiter, {
  overallEnroll: { kind: "token bucket", rate: 40, period: HOUR, capacity: 16 },
  enrollmentBucket: { kind: "token bucket", rate: 4, period: HOUR, capacity: 4 },
  join: { kind: "token bucket", rate: 6, period: MINUTE, capacity: 4 },
  send: { kind: "token bucket", rate: 12, period: MINUTE, capacity: 3 },
  report: { kind: "token bucket", rate: 4, period: HOUR, capacity: 2 },
  overallReport: { kind: "token bucket", rate: 12, period: HOUR, capacity: 10 },
  preference: { kind: "token bucket", rate: 30, period: MINUTE, capacity: 10 },
});
