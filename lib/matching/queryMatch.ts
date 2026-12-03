import { getAllCategoryConfigs, getCategoryConfig } from "@/lib/matching/categories";
import { classifyProductCategory } from "@/lib/matching/productCategoryClassifier";
import type { CategoryId, PriorityKey } from "@/lib/types";

export interface QueryMatch {
  /** Null when nothing in the words points at one category: the shopper is asked to pick. */
  category: CategoryId | null;
  subcategoryKey: string | null;
  /** Priorities the words mention, in the category's own order. At most three. */
  priorities: PriorityKey[];
}

const NO_MATCH = "__no_match__" as CategoryId;

function has(text: string, word: string): boolean {
  const w = word.toLowerCase().trim();
  if (!w) return false;
  // Whole-word match, so "fit" does not match "fitness" and "ear" does not match "wear".
  const escaped = w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^a-z0-9])${escaped}(s|es)?([^a-z0-9]|$)`).test(text);
}

/**
 * Reads a shopper's own words ("headphones that are comfy on long flights") with plain rules,
 * no AI: product-type keywords and category names pick the category, the category's own
 * priority labels and synonyms pick the priorities. It never guesses a category it has no
 * keyword for; it returns null and the page asks the shopper to choose one.
 */
export function matchQuery(raw: string, available?: CategoryId[]): QueryMatch {
  const text = ` ${raw.toLowerCase().replace(/[’']/g, "'")} `;
  const allowed = (id: CategoryId) => !available || available.includes(id);

  let category: CategoryId | null = null;
  // 1. A category's own name ("beauty", "home & kitchen") or a subcategory name.
  for (const cfg of getAllCategoryConfigs()) {
    if (!allowed(cfg.category)) continue;
    const words = cfg.label
      .toLowerCase()
      .split(/[^a-z]+/)
      .filter((w) => w.length > 3 && !["and", "personal", "accessories", "hobbies"].includes(w));
    if (words.some((w) => has(text, w)) || cfg.subcategories?.some((s) => has(text, s.label))) {
      category = cfg.category;
      break;
    }
  }
  // 2. Product-type keywords ("earbuds", "moisturizer", "laptop"), the same list the importers use.
  if (!category) {
    const guess = classifyProductCategory(text, NO_MATCH);
    if (guess !== NO_MATCH && allowed(guess)) category = guess;
  }
  if (!category) return { category: null, subcategoryKey: null, priorities: [] };

  const cfg = getCategoryConfig(category);
  const subcategoryKey =
    cfg.subcategories?.find((s) => has(text, s.label) || s.matchKeywords.some((k) => has(text, k)))?.key ?? null;
  const priorities = cfg.priorities
    .filter((p) => has(text, p.label) || p.synonyms.some((syn) => has(text, syn)))
    .map((p) => p.key)
    .slice(0, 3);
  return { category, subcategoryKey, priorities };
}
