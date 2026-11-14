import { NextResponse } from "next/server";
import { getCategoryIndex } from "@/lib/catalog/categoryIndex";
import { mentionCount, MIN_MENTIONS_FOR_CONFIDENCE } from "@/lib/ranking/evidence";
import { getCategoryConfig, isKnownCategory } from "@/lib/matching/categories";

export const runtime = "nodejs";

/**
 * Topics that every listed product has enough review evidence for (at least the same minimum
 * the rest of the site uses before it says anything about a priority). Used to pick the default
 * "category" question so a default question is never one the reviews cannot answer. Served from
 * the in-process category index: no SQL when warm.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const category = url.searchParams.get("category") ?? "";
  const slugs = (url.searchParams.get("slugs") ?? "").split(",").filter(Boolean).slice(0, 3);
  if (!isKnownCategory(category) || slugs.length === 0) return NextResponse.json({ topics: [] });
  const index = await getCategoryIndex(category);
  const chosen = slugs.map((s) => index.products.find((p) => p.slug === s));
  if (chosen.some((p) => !p)) return NextResponse.json({ topics: [] });
  const topics = getCategoryConfig(category)
    .priorities.map((def) => ({
      key: def.key,
      label: def.label,
      mentions: Math.min(...chosen.map((p) => mentionCount(p!.evidence[def.attribute]))),
    }))
    .filter((t) => t.mentions >= MIN_MENTIONS_FOR_CONFIDENCE)
    .sort((a, b) => b.mentions - a.mentions)
    .slice(0, 3);
  return NextResponse.json({ topics }, { headers: { "Cache-Control": "private, max-age=300" } });
}
