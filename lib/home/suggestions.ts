import "server-only";
import { getCategoryIndex } from "@/lib/catalog/categoryIndex";
import { mentionCount } from "@/lib/ranking/evidence";
import { getCategoryConfig } from "@/lib/matching/categories";
import type { CategoryId, PriorityKey } from "@/lib/types";

/** A suggested search is shown only when the reviews can back it: at least this many products
 * in the category each have at least this many reviews that mention the priority. */
const SUGGESTION_MIN_PRODUCTS_WITH_EVIDENCE = 8;
const SUGGESTION_MIN_MENTIONS = 5;
const MAX_SUGGESTIONS = 5;

export interface SearchSuggestion {
  label: string;
  href: string;
  category: CategoryId;
  priority: PriorityKey;
}

/**
 * Each suggestion opens /find with that category and priority already ranked from review
 * evidence (no AI, no extra database read once the category index is warm), and is offered only
 * if enough products have enough reviews about that priority.
 */
export async function buildSearchSuggestions(categories: { category: CategoryId; label: string; count: number }[]): Promise<SearchSuggestion[]> {
  const suggestions: SearchSuggestion[] = [];
  for (const cat of categories) {
    if (suggestions.length >= MAX_SUGGESTIONS) break;
    const cfg = getCategoryConfig(cat.category);
    const index = await getCategoryIndex(cat.category);
    for (const def of cfg.priorities.slice(0, 2)) {
      if (suggestions.length >= MAX_SUGGESTIONS) break;
      const covered = index.products.filter((p) => mentionCount(p.evidence[def.attribute]) >= SUGGESTION_MIN_MENTIONS).length;
      if (covered < SUGGESTION_MIN_PRODUCTS_WITH_EVIDENCE) continue;
      suggestions.push({
        label: `Best ${cfg.label.toLowerCase()} for ${def.label.toLowerCase()}`,
        href: `/find?category=${cat.category}&priority=${def.key}`,
        category: cat.category,
        priority: def.key,
      });
    }
  }
  return suggestions;
}

