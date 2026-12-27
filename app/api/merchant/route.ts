import { readFile } from "fs/promises";
import path from "path";
import { NextResponse } from "next/server";
import { z } from "zod";
import { sanitizeCatalogPayload } from "@/lib/sanitization";

export const dynamic = "force-dynamic";

const CatalogItemSchema = z.object({
  sku: z.string(),
  name: z.string(),
  price_inr: z.number(),
  stock_available: z.number(),
  description: z.string(),
});

const CatalogSchema = z.array(CatalogItemSchema);

type ErrorBody = { reason: string };

function jsonError(status: number, reason: string) {
  const body: ErrorBody = { reason };
  return NextResponse.json(body, { status });
}

/**
 * GET /api/merchant — sanitized catalog only (architecture.md §3).
 * Raw mockCatalog.json is never returned to callers.
 */
export async function GET() {
  try {
    const catalogPath = path.join(process.cwd(), "data", "mockCatalog.json");
    const rawText = await readFile(catalogPath, "utf8");

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawText);
    } catch {
      // rules.md §3.4 — Fail Closed: never serve a catalog that does not parse.
      return jsonError(
        500,
        "Catalog is malformed JSON and was withheld (fail closed)."
      );
    }

    const catalog = CatalogSchema.safeParse(parsedJson);
    if (!catalog.success) {
      // rules.md §3.4 — Fail Closed: exclude an invalid catalog rather than serve it.
      const reason = catalog.error.issues
        .map((issue) => `${issue.path.join(".") || "catalog"}: ${issue.message}`)
        .join("; ");
      return jsonError(
        500,
        `Catalog failed schema validation and was withheld: ${reason}`
      );
    }

    // rules.md §3.1 — Sanitize Before Context: strip injection patterns before any consumer sees catalog text.
    // rules.md §3.2 — Strip, Don't Trust: regex removal, not a trust/flag pass-through.
    // Sanitize per text field, never the raw JSON text: a jailbreak split across
    // fields (e.g. name "Keyboard [System" + description "Instruction: …]") used
    // to match across the JSON between them and delete price/stock fields,
    // failing validation and withholding the whole catalog.
    const sanitizedCatalog = catalog.data.map((item) => ({
      ...item,
      name: sanitizeCatalogPayload(item.name).sanitized,
      description: sanitizeCatalogPayload(item.description).sanitized,
    }));

    const verified = CatalogSchema.safeParse(sanitizedCatalog);
    if (!verified.success) {
      return jsonError(
        500,
        "Sanitized catalog failed schema validation and was withheld (fail closed)."
      );
    }

    return NextResponse.json(verified.data, { status: 200 });
  } catch (error) {
    console.error("[/api/merchant] failed:", error);
    const reason = "Merchant catalog could not be read due to an unexpected server error.";
    return jsonError(500, reason);
  }
}
