/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as crons from "../crons.js";
import type * as feedback from "../feedback.js";
import type * as feedbackReceipts from "../feedbackReceipts.js";
import type * as http from "../http.js";
import type * as model_guests from "../model/guests.js";
import type * as model_limits from "../model/limits.js";
import type * as model_policy from "../model/policy.js";
import type * as model_suspensions from "../model/suspensions.js";
import type * as model_visibility from "../model/visibility.js";
import type * as moderation from "../moderation.js";
import type * as publicGuestData from "../publicGuestData.js";
import type * as publicRooms from "../publicRooms.js";
import type * as relay from "../relay.js";
import type * as retention from "../retention.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  crons: typeof crons;
  feedback: typeof feedback;
  feedbackReceipts: typeof feedbackReceipts;
  http: typeof http;
  "model/guests": typeof model_guests;
  "model/limits": typeof model_limits;
  "model/policy": typeof model_policy;
  "model/suspensions": typeof model_suspensions;
  "model/visibility": typeof model_visibility;
  moderation: typeof moderation;
  publicGuestData: typeof publicGuestData;
  publicRooms: typeof publicRooms;
  relay: typeof relay;
  retention: typeof retention;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  rateLimiter: import("@convex-dev/rate-limiter/_generated/component.js").ComponentApi<"rateLimiter">;
};
