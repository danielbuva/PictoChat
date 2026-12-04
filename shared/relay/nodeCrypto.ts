import { Buffer } from "node:buffer";
import { createHash, createHmac, randomBytes } from "node:crypto";
import type { HubRuntime } from "./hub";

export const nodeHubCrypto: Omit<HubRuntime, "schedule"> = {
  randomId: (bytes) => randomBytes(bytes).toString("base64url"),
  privatePeer: (invitation, credential) => createHash("sha256")
    .update("dualscreen/private-peer/v1\0").update(invitation).update("\0").update(credential).digest("base64url").slice(0, 22),
  reportReference: (key, scope) => createHmac("sha256", Buffer.from(key, "base64url")).update(scope).digest("base64url"),
};
