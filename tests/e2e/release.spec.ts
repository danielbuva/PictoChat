import { expect, test } from "@playwright/test";
import { checkRelease } from "../../scripts/check-release.mjs";

test("the local production package serves one safe, private-only release", async ({ baseURL }) => {
  const report = await checkRelease(baseURL!, { loopback: true, expectPrivateOnly: true });
  expect(report).toMatchObject({
    relay: "durable-object",
    privateChat: "passed",
    originRejections: "passed",
    publicRoomsClosed: "passed",
    hostedFeedbackClosed: "passed",
  });
});
