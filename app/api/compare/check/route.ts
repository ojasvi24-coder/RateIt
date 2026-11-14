import { NextResponse } from "next/server";
import { checkComparisonAvailability } from "@/lib/catalog/comparison";

/**
 * Tells /compare which of a set of product ids can still be compared and, for each one that
 * cannot, why. Used for stale links and a stored selection, so the shopper sees which item
 * is unavailable by name and can replace it. Uses the same rule as the AI endpoint.
 */
export async function GET(request: Request) {
  const ids = (new URL(request.url).searchParams.get("ids") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 8);
  if (ids.length === 0) return NextResponse.json({ items: [] });
  const items = await checkComparisonAvailability(ids);
  return NextResponse.json({ items });
}
