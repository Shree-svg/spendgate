import { createHmac, randomBytes, timingSafeEqual } from "crypto";
import { getNonceStore } from "./nonceStore";
import { TOKEN_TTL_MS, TOKEN_TTL_SECONDS } from "./tokenConstants";

export { TOKEN_TTL_MS, TOKEN_TTL_SECONDS };

/**
 * Bounded Intent Token — a cryptographically bound spending mandate.
 * AI reasoning may propose values; only this token authorizes execution.
 * Field names match architecture.md §2.1 (sku, maxAmount, expiry, nonce).
 */
export interface IntentToken {
  sku: string;
  maxAmount: number;
  expiry: number;
  nonce: string;
  cryptographicSignature: string;
}

export interface Invoice {
  sku: string;
  amount: number;
}

export type TransactionStatus = "SUCCESS" | "FAILED";

export type TransactionFailureCode =
  | "SIGNATURE_MISMATCH"
  | "TOKEN_EXPIRED"
  | "SKU_MISMATCH"
  | "PRICE_CEILING_EXCEEDED"
  | "TOKEN_REPLAY"
  | "NONCE_STORE_UNAVAILABLE";

export interface TransactionResult {
  status: TransactionStatus;
  reason: string;
  code?: TransactionFailureCode;
  orderId?: string;
}

// Spent nonces live in the persistent nonce store (lib/nonceStore.ts) so
// replay protection survives restarts; entries are pruned at token expiry.

// Ephemeral per-process secret for local/demo use when INTENT_TOKEN_SECRET is
// unset: tokens stay unforgeable (unlike a hardcoded fallback anyone can read
// in the source), they just stop validating after a restart.
let ephemeralSecret: string | null = null;

function verifierSecret(): string {
  const configured = process.env.INTENT_TOKEN_SECRET;
  if (configured && configured.length >= 16) return configured;
  if (process.env.NODE_ENV === "production") {
    // Fail closed: a deployed gateway must never sign/verify with a guessable
    // or per-instance secret. Set INTENT_TOKEN_SECRET (>=16 chars) in the
    // deployment environment.
    throw new Error("INTENT_TOKEN_SECRET must be set to a random value of at least 16 characters in production");
  }
  if (!ephemeralSecret) ephemeralSecret = randomBytes(32).toString("hex");
  return ephemeralSecret;
}

function computeSignature(
  sku: string,
  maxAmount: number,
  expiry: number,
  nonce: string
): string {
  // architecture.md §2.1 — SHA-256 over {sku, maxAmount, expiry, nonce}.
  // Server secret is appended so clients cannot forge tokens (rules.md §1.6).
  const canonical = JSON.stringify({ sku, maxAmount, expiry, nonce });
  return createHmac("sha256", verifierSecret()).update(canonical).digest("hex");
}

/**
 * architecture.md §2.1 — generateIntentToken(sku, maxAmount, expiresInSeconds).
 * TTL is capped at 180s (rules.md §1.3); never mint an unbounded token.
 */
export function generateIntentToken(
  sku: string,
  maxAmount: number,
  expiresInSeconds: number
): IntentToken {
  const boundedSeconds = Math.min(
    Math.max(expiresInSeconds, 1),
    TOKEN_TTL_SECONDS
  );
  const expiry = Date.now() + boundedSeconds * 1000;
  const nonce = randomBytes(16).toString("hex");

  return {
    sku,
    maxAmount,
    expiry,
    nonce,
    cryptographicSignature: computeSignature(sku, maxAmount, expiry, nonce),
  };
}

/**
 * architecture.md §2.1 — validateTransaction(token, invoice).
 * Deterministic TypeScript, zero LLM calls. Async only because consuming
 * the nonce goes through the (possibly shared) nonce store.
 */
export async function validateTransaction(
  token: IntentToken,
  invoice: Invoice
): Promise<TransactionResult> {
  const expectedSignature = computeSignature(
    token.sku,
    token.maxAmount,
    token.expiry,
    token.nonce
  );

  // rules.md §1.6 — Signature Integrity: re-derive HMAC-SHA256 server-side,
  // compared in constant time.
  const given = Buffer.from(token.cryptographicSignature);
  const expected = Buffer.from(expectedSignature);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return {
      status: "FAILED",
      code: "SIGNATURE_MISMATCH",
      reason:
        "SIGNATURE_MISMATCH: cryptographic signature does not match the re-derived SHA-256 hash. The token was tampered with or minted with a different secret.",
    };
  }

  // rules.md §1.3 — Hard Expiration (TTL). Also reject expiry further out
  // than the max TTL (+30s clock skew): minting caps TTL at 180s, so a
  // longer-lived token was not minted by this gateway.
  if (token.expiry - Date.now() > TOKEN_TTL_MS + 30_000) {
    return {
      status: "FAILED",
      code: "TOKEN_EXPIRED",
      reason:
        "TOKEN_EXPIRED: token expiry exceeds the maximum 180s TTL and cannot authorize a transaction.",
    };
  }
  if (Date.now() >= token.expiry) {
    return {
      status: "FAILED",
      code: "TOKEN_EXPIRED",
      reason:
        "TOKEN_EXPIRED: this intent token's TTL has elapsed. Expired tokens cannot authorize a transaction.",
    };
  }

  // rules.md §1.5 — SKU Binding.
  if (invoice.sku !== token.sku) {
    return {
      status: "FAILED",
      code: "SKU_MISMATCH",
      reason: `SKU_MISMATCH: token is bound to ${token.sku} but the invoice is for ${invoice.sku}. A token must never authorize a different SKU.`,
    };
  }

  // rules.md §1.2 — Strict Price Ceiling.
  if (invoice.amount > token.maxAmount) {
    return {
      status: "FAILED",
      code: "PRICE_CEILING_EXCEEDED",
      reason: `PRICE_CEILING_EXCEEDED: invoice amount ${invoice.amount} exceeds token maxAmount ${token.maxAmount}.`,
    };
  }

  // rules.md §1.4 — Single-Use Tokens. Atomic check-and-consume against
  // the persistent store: survives restarts (and, with a Redis/DB
  // adapter, spans instances). Note the nonce is consumed here, before
  // any Razorpay order creation in the gateway route — if order creation
  // then fails, the token is still spent and a fresh one must be minted
  // (deliberate: never allow a second spend attempt on one mandate).
  let consumed: boolean;
  try {
    consumed = await getNonceStore().consume(token.nonce, token.expiry);
  } catch (err) {
    // Fail closed: without replay protection we must not authorise.
    console.error("[securityGate] nonce store unavailable:", err);
    return {
      status: "FAILED",
      code: "NONCE_STORE_UNAVAILABLE",
      reason:
        "NONCE_STORE_UNAVAILABLE: replay-protection store is unavailable, so this token cannot be authorised. Mint a fresh token and retry.",
    };
  }
  if (!consumed) {
    return {
      status: "FAILED",
      code: "TOKEN_REPLAY",
      reason:
        "TOKEN_REPLAY: this intent token was already consumed by a successful validateTransaction call and cannot be reused.",
    };
  }

  return {
    status: "SUCCESS",
    reason: "Transaction authorized within bounded intent. Human approval is still required before funds move.",
  };
}
