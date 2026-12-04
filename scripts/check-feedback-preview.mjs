import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import { releaseOrigin } from "./check-release.mjs";

try {
  const [origin, confirmation, ...extra] = process.argv.slice(2);
  assert(origin && confirmation === "--confirm-public-synthetic-issue" && !extra.length,
    "Usage: node scripts/check-feedback-preview.mjs <preview-https-origin> --confirm-public-synthetic-issue");
  const target = releaseOrigin(origin, false);
  const secret = process.env.PICTOCHAT_FEEDBACK_PREVIEW_TRIGGER_SECRET;
  assert(/^[a-f0-9]{64}$/.test(secret ?? ""), "Load the preview operator credential through the secret store");

  const submit = async (suffix, body) => {
    const reply = await fetch(new URL(`/api/feedback/preview${suffix}`, target), {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(20_000),
      headers: { Origin: target.origin, Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    assert(reply.ok, `Preview ${suffix ? "preparation" : "submission"} returned HTTP ${reply.status}`);
    return reply.json();
  };

  const ready = await submit("/prepare", {});
  assert(ready.available === true && /^\d{13}\.[a-f0-9]{32}\.[a-f0-9]{64}$/.test(ready.challenge),
    "Preview feedback did not return a valid challenge");
  await wait(1600);
  const result = await submit("", { challenge: ready.challenge, website: "" });
  const number = result.previewIssue?.number;
  if (Number.isSafeInteger(number) && number > 0) {
    console.log(JSON.stringify({ status: result.status, issue: `https://github.com/danielbuva/dualscreen-space/issues/${number}`,
      labelled: result.previewIssue.labelled === true }, null, 2));
  }
  assert((result.status === "submitted" || result.status === "duplicate") && result.previewIssue?.labelled === true && number > 0,
    "Synthetic issue delivery or label was unconfirmed. Check GitHub before rerunning the probe.");
} catch (error) {
  console.error(`Preview feedback check failed. ${error.message}`);
  process.exitCode = 1;
}
