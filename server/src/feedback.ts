import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { createFeedbackRelay, FEEDBACK_PREPARE, feedbackResponse } from "../../shared/relay/feedback";
import { clientIp, networkBucket, type TrustProxy } from "./ip";
import { websocketOriginAllowed } from "./origin";

export { FEEDBACK_PREPARE, FEEDBACK_SUBMIT } from "../../shared/relay/feedback";

export function feedbackHandler(env: NodeJS.ProcessEnv, trustProxy: TrustProxy, origins: ReadonlySet<string>) {
  const relay = createFeedbackRelay({
    enabled: env.PICTOCHAT_FEEDBACK_SUBMISSION === "true",
    secret: env.PICTOCHAT_FEEDBACK_SECRET,
    siteUrl: env.CONVEX_SITE_URL,
    otherSecrets: [env.PICTOCHAT_RELAY_SECRET, env.PICTOCHAT_COHORT_KEY],
    allowLoopback: true,
  });

  return async (req: IncomingMessage, res: ServerResponse, path: string) => {
    let response: Response;
    if (req.method !== "POST") {
      response = feedbackResponse({ status: "invalid" }, 405, "POST");
    } else if (!req.headers.origin || !websocketOriginAllowed(req.headers.origin, req, origins, trustProxy)) {
      response = feedbackResponse({ status: "invalid" }, 403);
    } else {
      const headers = new Headers();
      const contentType = req.headers["content-type"];
      if (contentType) headers.set("Content-Type", contentType);
      const options = { method: "POST", headers, body: Readable.toWeb(req) as ReadableStream<Uint8Array>, duplex: "half" } as const;
      const request = new Request(new URL(path, "http://localhost"), options);
      response = await relay(request, path === FEEDBACK_PREPARE, networkBucket(clientIp(req, trustProxy)));
    }
    res.writeHead(response.status, Object.fromEntries(response.headers)).end(await response.text());
  };
}
