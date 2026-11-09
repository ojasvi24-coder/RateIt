import { NextResponse } from "next/server";
import { generateCompareRecommendation } from "@/lib/assistant/compareRecommendation";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      { error: "The AI assistant is not configured on this server. Set ANTHROPIC_API_KEY to enable it." },
      { status: 503 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be JSON." }, { status: 400 });
  }

  const { productIds, priorities } = (body ?? {}) as { productIds?: unknown; priorities?: unknown };
  if (!Array.isArray(productIds) || !productIds.every((id) => typeof id === "string") || productIds.length < 2) {
    return NextResponse.json({ error: "productIds must be an array of at least two strings." }, { status: 400 });
  }
  if (!Array.isArray(priorities) || !priorities.every((p) => typeof p === "string")) {
    return NextResponse.json({ error: "priorities must be an array of strings." }, { status: 400 });
  }
  if (productIds.length > 4) {
    return NextResponse.json({ error: "productIds must be 4 or fewer." }, { status: 400 });
  }

  const result = await generateCompareRecommendation(productIds as string[], priorities as string[]);
  if (!result) {
    return NextResponse.json({ error: "Could not generate a recommendation for these products." }, { status: 502 });
  }

  return NextResponse.json(result);
}
