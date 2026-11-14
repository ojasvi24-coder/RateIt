import { NextResponse } from "next/server";
import { getCategoryConfig, isKnownCategory } from "@/lib/matching/categories";
import { getCategoryIndex } from "@/lib/catalog/categoryIndex";
import { measureQueries } from "@/lib/dbStats";
import { activeRanker, rankProducts, rankerEval } from "@/lib/ranking/trained";
import { insightFromEvidence } from "@/lib/ranking/insightFromEvidence";
import type { PriorityKey } from "@/lib/types";

export const runtime = "nodejs";

const MAX_PRIORITIES = 5;

/**
 * Ranks one category for a shopper. Order of operations is fixed: the shopper's explicit
 * filters (category, budget, subcategory) remove products first, then the active ranker orders
 * what is left. The ranker (trained, or the rule-based baseline as the fallback) runs in this
 * process on the category's cached evidence index, so a warm request costs no database query.
 * `X-DB-Queries` reports how many SQL statements this request sent.
 */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be JSON." }, { status: 400 });
  }
  const { category, priorities, budgetCents, subcategoryKey } = (body ?? {}) as {
    category?: unknown;
    priorities?: unknown;
    budgetCents?: unknown;
    subcategoryKey?: unknown;
  };

  if (typeof category !== "string" || !isKnownCategory(category)) {
    return NextResponse.json({ error: "category must be a known category id." }, { status: 400 });
  }
  const config = getCategoryConfig(category);
  if (
    !Array.isArray(priorities) ||
    priorities.length === 0 ||
    priorities.length > MAX_PRIORITIES ||
    !priorities.every((p) => typeof p === "string" && config.priorities.some((def) => def.key === p))
  ) {
    return NextResponse.json({ error: `priorities must be 1 to ${MAX_PRIORITIES} keys from this category.` }, { status: 400 });
  }
  if (budgetCents != null && !(typeof budgetCents === "number" && Number.isFinite(budgetCents) && budgetCents > 0)) {
    return NextResponse.json({ error: "budgetCents must be a positive number." }, { status: 400 });
  }
  if (subcategoryKey != null && typeof subcategoryKey !== "string") {
    return NextResponse.json({ error: "subcategoryKey must be a string." }, { status: 400 });
  }

  const defs = (priorities as PriorityKey[]).map((key) => config.priorities.find((d) => d.key === key)!);
  const subcategoryValues = subcategoryKey
    ? (config.subcategories?.find((s) => s.key === subcategoryKey)?.matchKeywords ?? [])
    : null;

  const { result: index, statements } = await measureQueries(() => getCategoryIndex(category));

  const ranked = rankProducts(index.products, {
    filters: { category, budgetCents: (budgetCents as number | null | undefined) ?? null, subcategoryValues },
    scenario: { attributes: defs.map((d) => d.attribute) },
    // Several priorities can share one attribute (Travel and Comfort both read "comfort"). The
    // shopper's own choices name it first, then the category's order, so the text says "comfort"
    // when the shopper asked about comfort.
    labels: Object.fromEntries([...defs, ...config.priorities].reverse().map((d) => [d.attribute, d.label])),
  });

  const bySlug = new Map(index.products.map((p) => [p.slug, p]));
  const refs = defs.map((d) => ({ key: d.key, attribute: d.attribute, label: d.label }));
  const results = ranked.map((row) => ({
    productId: row.slug,
    score: row.score,
    insight: insightFromEvidence(bySlug.get(row.slug)!, refs, row.score),
    explanations: row.explanations,
  }));

  return NextResponse.json(
    { ranker: activeRanker(), rankerVersion: rankerEval.active ? "v2" : "baseline", total: results.length, results },
    { headers: { "X-DB-Queries": String(statements) } },
  );
}
