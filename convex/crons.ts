import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();
crons.interval("expire public chat data", { minutes: 5 }, internal.retention.expire, {});
export default crons;
