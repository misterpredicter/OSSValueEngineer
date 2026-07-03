/**
 * Outbound-network barrel (CA10). The ONLY sanctioned way any workstream makes a user-influenced
 * outbound request. CA9's webhook delivery (`src/server/events/handlers/webhook.ts`) and CA11's
 * future web-research tool MUST import `safeFetch`/`validateOutboundUrl` from here rather than
 * calling `fetch`/`https.request` directly (blueprint risk R8).
 */

export {
  safeFetch,
  validateOutboundUrl,
  pinTarget,
  SsrfBlockedError,
  type SafeFetchOptions,
  type SafeFetchResult,
  type SafeFetchDeps,
  type PinnedTarget,
  type RawResponse,
} from "./safeFetch";
export { classifyIp, isBlockedIp, type BlockReason, type IpClassification } from "./ipRanges";
