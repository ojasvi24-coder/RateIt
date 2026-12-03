import "server-only";
import { getCategoryIndex } from "@/lib/catalog/categoryIndex";
import { getCategoryConfig } from "@/lib/matching/categories";
import { getAggregateRating, getProduct } from "@/lib/matching";
import { rankProducts } from "@/lib/ranking/trained";
import { insightFromEvidence } from "@/lib/ranking/insightFromEvidence";
import type { AggregateRating, CategoryId, FitLabel, PriorityKey, Product } from "@/lib/types";

export interface HeroExample {
  product: Product;
  rating: AggregateRating;
  categoryLabel: string;
  priorityKey: PriorityKey;
  priorityLabel: string;
  fit: FitLabel;
  /** The ranker's own evidence sentence for this priority, never written for the page. */
  reason: string | null;
}

/**
 * The home page's floating example cards. Each one is the real top-ranked product for a real
 * search (a category and one priority that enough reviews cover), with its real rating, real
 * review count and the ranker's own evidence sentence. Nothing on the card is written for show.
 */
export async function getHeroExamples(searches: { category: CategoryId; priority: PriorityKey }[], limit = 2): Promise<HeroExample[]> {
  const out: HeroExample[] = [];
  const usedCategories = new Set<string>();
  // Prefer one card per category, so the two cards show two different kinds of product.
  const ordered = [...searches.filter((s, i, all) => all.findIndex((x) => x.category === s.category) === i), ...searches];
  for (const search of ordered) {
    if (out.length >= limit) break;
    if (usedCategories.has(search.category) && out.length < limit - 1) continue;
    const config = getCategoryConfig(search.category);
    const def = config.priorities.find((p) => p.key === search.priority);
    if (!def) continue;
    const index = await getCategoryIndex(search.category);
    const ranked = rankProducts(index.products, {
      filters: { category: search.category, budgetCents: null, subcategoryValues: null },
      scenario: { attributes: [def.attribute] },
      labels: { [def.attribute]: def.label },
    });
    const bySlug = new Map(index.products.map((p) => [p.slug, p]));
    for (const row of ranked.slice(0, 5)) {
      if (out.some((e) => e.product.id === row.slug)) continue;
      const entry = bySlug.get(row.slug);
      if (!entry) continue;
      const insight = insightFromEvidence(entry, [{ key: def.key, attribute: def.attribute, label: def.label }], row.score);
      if (insight.overallFitLabel !== "good_fit") continue;
      const product = await getProduct(row.slug);
      if (!product || !product.images.some((img) => img.kind === "official")) continue;
      const rating = await getAggregateRating(row.slug);
      out.push({
        product,
        rating,
        categoryLabel: config.label,
        priorityKey: def.key,
        priorityLabel: def.label,
        fit: insight.overallFitLabel,
        reason: row.explanations.find((e) => e.kind === "strength")?.text ?? null,
      });
      usedCategories.add(search.category);
      break;
    }
  }
  return out;
}
