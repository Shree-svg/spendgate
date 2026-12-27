/**
 * Intent-token TTL constants, split out of securityGate.ts so client
 * components (via lib/agentLoop.ts) can read the TTL without pulling the
 * server-only signing / nonce-store code (crypto, fs) into the browser
 * bundle. securityGate.ts re-exports these for existing server imports.
 */
/** rules.md §1.3 — Hard Expiration (TTL): 180,000 ms (3 minutes). */
export const TOKEN_TTL_MS = 180_000;
export const TOKEN_TTL_SECONDS = TOKEN_TTL_MS / 1000;
