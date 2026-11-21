import { NextResponse } from "next/server";
import { getCategoryIndex } from "@/lib/catalog/categoryIndex";
import { mentionCount, MIN_MENTIONS_FOR_CONFIDENCE } from "@/lib/ranking/evidence";
import { getCategoryConfig, isKnownCategory } from "@/lib/matching/categories";

export const runtime = "nodejs";

/**
 * Review coverage for the listed products, served from the in-process category index (no SQL when
 * warm). Two views of the same counts:
 *  - `topics`: topics that EVERY listed product has enough reviews for (at least the minimum the
 *    rest of the site uses before it says anything about a priority). Used to pick the default
 *    Ask question so a default question is never one the reviews cannot answer.
 *  - `coverage`: for every priority of the category, how many reviews mention it per product.
 *    Used by the compare page to show real counts and to suggest priorities that have evidence.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const category = url.searchParams.get("category") ?? "";
  const slugs = (url.searchParams.get("slugs") ?? "").split(",").filter(Boolean).slice(0, 3);
  if (!isKnownCategory(category) || slugs.length === 0) return NextResponse.json({ topics: [], coverage: [] });
  const index = await getCategoryIndex(category);
  const chosen = slugs.map((s) => index.products.find((p) => p.slug === s));
  if (chosen.some((p) => !p)) return NextResponse.json({ topics: [], coverage: [] });

  const coverage = getCategoryConfig(category).priorities.map((def) => ({
    key: def.key,
    label: def.label,
    attribute: def.attribute,
    perProduct: Object.fromEntries(chosen.map((p) => [p!.slug, mentionCount(p!.evidence[def.attribute])])),
  }));
  const topics = coverage
    .map((row) => ({ key: row.key, label: row.label, mentions: Math.min(...Object.values(row.perProduct)) }))
    .filter((t) => t.mentions >= MIN_MENTIONS_FOR_CONFIDENCE)
    .sort((a, b) => b.mentions - a.mentions)
    .slice(0, 3);
  return NextResponse.json({ topics, coverage }, { headers: { "Cache-Control": "private, max-age=300" } });
}
