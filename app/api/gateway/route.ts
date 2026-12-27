import { NextResponse } from "next/server";
import { z } from "zod";
import { validateTransaction } from "@/lib/securityGate";
import { rateLimited } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";

const IntentTokenSchema = z.object({
  sku: z.string().min(1).max(64),
  maxAmount: z.number().nonnegative().max(1_000_000),
  expiry: z.number().positive(),
  nonce: z.string().min(1).max(128),
  cryptographicSignature: z.string().min(1).max(128),
});

const InvoiceSchema = z.object({
  sku: z.string().min(1).max(64),
  amount: z.number().positive().max(1_000_000),
});

const GatewayRequestSchema = z.object({
  token: IntentTokenSchema,
  invoice: InvoiceSchema,
});

type ErrorBody = { reason: string };

function jsonError(status: number, reason: string) {
  const body: ErrorBody = { reason };
  return NextResponse.json(body, { status });
}

function statusForFailure(code: string | undefined): number {
  // rules.md §1.3 — expired tokens are 401 Unauthorized, not a generic 403.
  if (code === "TOKEN_EXPIRED") {
    return 401;
  }
  if (code === "NONCE_STORE_UNAVAILABLE") {
    return 503; // fail-closed store outage, not a client fault
  }
  // architecture.md §3 / §6 — all other gate denials are 403 with a structured reason.
  return 403;
}

/**
 * POST /api/gateway — the only authorization surface (architecture.md §3).
 * Fully deterministic. No LLM calls (rules.md §1 — Deterministic Security Rules).
 */
export async function POST(request: Request) {
  if (rateLimited(request, "gateway", 60, 60_000)) return jsonError(429, "Too many requests, please slow down");
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return jsonError(400, "Request body must be valid JSON.");
  }

  const parsed = GatewayRequestSchema.safeParse(raw);
  if (!parsed.success) {
    // rules.md §4.2 — Reason Transparency: name the failing field, never "Bad Request".
    const reason = parsed.error.issues
      .map((issue) => `${issue.path.join(".") || "body"}: ${issue.message}`)
      .join("; ");
    return jsonError(400, reason);
  }

  try {
    const { token, invoice } = parsed.data;

    // rules.md §1.1 — No Direct Wallet Access: execution only via Bounded Intent Token.
    // rules.md §1.2 — Strict Price Ceiling (enforced inside validateTransaction).
    // rules.md §1.4 — Single-Use Tokens (enforced inside validateTransaction).
    // rules.md §1.5 — SKU Binding (enforced inside validateTransaction).
    // rules.md §1.6 — Signature Integrity (enforced inside validateTransaction).
    // rules.md §2.4 — Terminal Halt: this route never retries or consults an LLM.
    const result = await validateTransaction(token, invoice);

    if (result.status !== "SUCCESS") {
      // rules.md §4.2 — Human-readable reason, never a generic "transaction failed".
      return jsonError(statusForFailure(result.code), result.reason);
    }

    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;

    if (!keyId || !keySecret) {
      // Missing test-mode keys
      return jsonError(500, "Payment gateway is not configured on the server");
    }

    const auth = Buffer.from(`${keyId}:${keySecret}`).toString("base64");
    const rzpResponse = await fetch("https://api.razorpay.com/v1/orders", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Basic ${auth}`,
      },
      body: JSON.stringify({
        amount: Math.round(invoice.amount * 100), // paise
        currency: "INR",
        receipt: invoice.sku.slice(0, 40),
        notes: {
          token_nonce: token.nonce,
        },
      }),
    });

    const rzpData = await rzpResponse.json();

    if (!rzpResponse.ok) {
      console.error("[/api/gateway] Razorpay error:", rzpData.error?.code || rzpResponse.status);
      return jsonError(502, "Payment gateway rejected the order");
    }

    result.orderId = rzpData.id;
    result.reason = `Order created successfully: ${rzpData.id}. Human approval is still required before funds move.`;

    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    console.error("[/api/gateway] failed:", error);
    const reason = "Gateway validation failed unexpectedly.";
    return jsonError(500, reason);
  }
}
