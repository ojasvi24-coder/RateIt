import { looksLikeAddOn, nameHead } from "@/lib/catalog/accessoryRules";
import { mentionCount, type RankableProduct } from "@/lib/ranking/evidence";

/**
 * Example questions for Ask RateIt, each shown only if the stored reviews can answer it. A
 * candidate names a category, the kind of product it is about (matched on the product name, with
 * accessories excluded) and the review topic it depends on. It passes only if enough of those
 * products each have enough reviews that mention the topic. Pure: it takes the category's
 * products, so it is tested without a database, and the route serves it from the in-memory
 * category index (no extra Neon read once warm).
 */

export interface ExampleCandidate {
  text: string;
  category: string;
  /** What the product's name must look like. */
  include: RegExp;
  /** Names to leave out (cases, bags, chargers and the like). */
  exclude?: RegExp;
  /** The review topic the question depends on (a category attribute key). */
  attribute: string;
}

export const MIN_EXAMPLE_PRODUCTS = 6;
export const MIN_EXAMPLE_MENTIONS = 5;

// Add-ons (cases, bags, chargers, docks) are left out by looksLikeAddOn, and the product type is
// matched against the head of the name only (see nameHead), so "Mouse for Laptop" is not a laptop.
export const EXAMPLE_CANDIDATES: ExampleCandidate[] = [
  { text: "A comfortable pair of headphones for long flights", category: "headphones", include: /\b(headphones?|earbuds?|earphones?)\b/i, attribute: "comfort" },
  { text: "A game controller that holds up to heavy use", category: "gaming_toys_hobbies", include: /\bcontrollers?\b/i, attribute: "durability" },
  { text: "A wireless mouse with long battery life", category: "electronics", include: /\bmouse\b/i, attribute: "battery" },
  { text: "A comfortable shirt for everyday wear", category: "clothing_accessories", include: /\bshirts?\b/i, attribute: "comfort" },
];

export type ExampleProduct = Pick<RankableProduct, "evidence"> & { name: string };

export function isBackedByReviews(candidate: ExampleCandidate, products: ExampleProduct[]): boolean {
  const matching = products.filter(
    (p) => candidate.include.test(nameHead(p.name)) && !(candidate.exclude?.test(p.name) ?? false) && !looksLikeAddOn(p.name),
  );
  const backed = matching.filter((p) => mentionCount(p.evidence[candidate.attribute]) >= MIN_EXAMPLE_MENTIONS);
  return backed.length >= MIN_EXAMPLE_PRODUCTS;
}

/** The first `limit` candidates the reviews can back, in the order listed. */
export function pickExamples(
  productsByCategory: Record<string, ExampleProduct[]>,
  limit = 3,
  candidates: ExampleCandidate[] = EXAMPLE_CANDIDATES,
): string[] {
  const picked: string[] = [];
  for (const candidate of candidates) {
    if (picked.length >= limit) break;
    if (isBackedByReviews(candidate, productsByCategory[candidate.category] ?? [])) picked.push(candidate.text);
  }
  return picked;
}
