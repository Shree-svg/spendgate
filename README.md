# SpendGate
You ask an agent to buy a charger. It has a perfectly valid signed token for Rs 2,000, yet buys headphones instead. A signature only proves the token was not altered; it does not prove the purchase matches your intent. SpendGate binds the token to the item, the shop/merchant, the person/recipient and the amount. If any of them mismatch, it stops and escalates to a human. It never executes first and logs afterwards.

A demo of bounded spending for AI purchasing agents. An LLM agent picks a product and proposes a purchase, and a deterministic gate checks it against a signed, short-lived, single-use **Bounded Intent Token** before a Razorpay order is created.

**Stack:** Next.js 14 · React 18 · TypeScript · Groq · Razorpay · Zod · Tailwind CSS 3

## How it works

```mermaid
flowchart LR
  C[Merchant catalog] --> S[Sanitizer]
  S --> A[Buyer agent]
  A -->|SKU + max amount| B["/api/buyer: mint token"]
  A -->|invoice| G["/api/gateway: verify"]
  B --> G
  G --> R[Razorpay order]
  R --> H[Approval banner]
```

The gate ([`lib/securityGate.ts`](lib/securityGate.ts)) makes no LLM calls. It rejects a transaction if:

| Check | Failure code |
|---|---|
| Token fields were altered | `SIGNATURE_MISMATCH` |
| Token is past its TTL (max 180 s) | `TOKEN_EXPIRED` |
| Invoice SKU differs from the token | `SKU_MISMATCH` |
| Amount exceeds `maxAmount` | `PRICE_CEILING_EXCEEDED` |
| Token was already used | `TOKEN_REPLAY` |

The sanitizer normalizes common Cyrillic look-alikes, decodes Base64 and strips known injection patterns before the agent sees catalog text.

## Getting started

Requires Node.js 18.17+, a [Groq API key](https://console.groq.com) and Razorpay **test-mode** keys.

```bash
git clone https://github.com/Shree-svg/spendgate.git
cd spendgate
npm install
cp .env.example .env.local
npm run dev
```

Open http://localhost:3000.

| Variable | Required | Purpose |
|---|---|---|
| `GROQ_API_KEY` | Yes | Buyer agent (can also be set in the app's settings) |
| `RAZORPAY_KEY_ID` | Yes | Order creation |
| `RAZORPAY_KEY_SECRET` | Yes | Order creation |
| `INTENT_TOKEN_SECRET` | Outside local demos | Signs tokens. The default is public |

## Tests

```bash
npx tsx scripts/test-sanitization.ts
npx tsx scripts/test-normal.ts        # false-positive check
npx tsx scripts/redteam-bench.ts      # rewrites docs/METRICS.md
```

The benchmark uses a mocked LLM and repeats fixed attack inputs 50 times each. It shows that those known cases are blocked, not that new attacks would be. Results are in [docs/METRICS.md](docs/METRICS.md).

## Security scope

This is a prototype. Do not use it with live payment keys.

- **The ceiling is chosen by the agent.** `maxAmount` comes from the LLM's proposal, not from a limit the user sets separately.
- **`/api/buyer` is unauthenticated,** so any caller can mint a token for any amount.
- **Approval comes after order creation.** The Approve button records the decision in the audit log; it does not gate the Razorpay call.
- **Used nonces are kept in memory** and forgotten on restart.
- **Sanitization is pattern-based** and can be bypassed by new phrasings.
- **`/api/debug/raw-catalog`** serves the unsanitized catalog for the attack simulator. Remove it before any deployment.

## License

[MIT](LICENSE)
