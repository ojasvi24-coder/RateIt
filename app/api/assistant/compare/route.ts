import { NextResponse } from "next/server";
import { generateCompareRecommendation } from "@/lib/assistant/compareRecommendation";

export const runtime = "nodejs";

/**
 * The AI recommendation for /compare. This endpoint is optional: the side-by-side table on
 * /compare is built from catalog data and never calls it, so any failure here leaves a
 * usable comparison. Each failure has its own code so the page can say what happened.
 */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be JSON.", code: "bad_request" }, { status: 400 });
  }

  const { productIds, priorities } = (body ?? {}) as { productIds?: unknown; priorities?: unknown };
  if (!Array.isArray(productIds) || !productIds.every((id) => typeof id === "string") || productIds.length < 2) {
    return NextResponse.json(
      { error: "productIds must be an array of at least two strings.", code: "bad_request" },
      { status: 400 },
    );
  }
  if (!Array.isArray(priorities) || !priorities.every((p) => typeof p === "string")) {
    return NextResponse.json({ error: "priorities must be an array of strings.", code: "bad_request" }, { status: 400 });
  }
  if (productIds.length > 4) {
    return NextResponse.json({ error: "productIds must be 4 or fewer.", code: "bad_request" }, { status: 400 });
  }

  const outcome = await generateCompareRecommendation(productIds as string[], priorities as string[]);
  if (outcome.ok) return NextResponse.json(outcome.result);

  const { failure } = outcome;
  switch (failure.code) {
    case "not_configured":
      return NextResponse.json(
        { error: "The AI assistant is not configured on this server. Set GROQ_API_KEY to enable it.", code: failure.code },
        { status: 503 },
      );
    case "unavailable":
      return NextResponse.json(
        {
          error: "One or more of these products can no longer be compared.",
          code: failure.code,
          items: failure.items.map((i) => ({ id: i.id, name: i.name, message: i.message, block: i.block })),
        },
        { status: 409 },
      );
    case "mixed_categories":
      return NextResponse.json({ error: "Products must be from the same category.", code: failure.code }, { status: 400 });
    case "too_few_products":
      return NextResponse.json({ error: "Choose at least two products.", code: failure.code }, { status: 400 });
    case "llm_failed":
      return NextResponse.json(
        {
          error: failure.busy
            ? "The AI assistant is busy right now. The comparison table above is unaffected; try again in a moment."
            : "The AI summary could not be generated. The comparison table above is unaffected.",
          code: failure.code,
          busy: failure.busy,
        },
        { status: failure.busy ? 429 : 502 },
      );
  }
}
