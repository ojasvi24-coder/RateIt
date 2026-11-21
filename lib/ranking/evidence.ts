/**
 * Ranking from compact evidence aggregates, not from loaded reviews.
 *
 * Ranking a whole category used to load every review (with mentions and media) of every
 * product in it on each search. A product's evidence about a shopper's priority is fully
 * described by a handful of numbers per (attribute, polarity): how many reviews mention it
 * and the sum of their quality weights. That is one small GROUP BY for the whole category
 * (lib/catalog/categoryIndex.ts), and everything here is pure arithmetic on it, so it is
 * identical in the app, in the training script and in tests.
 */

export type Polarity = "positive" | "negative" | "mixed";
export interface Tally {
  /** Reviews that mention the attribute with this polarity. */
  n: number;
  /** Sum of those reviews' quality weights (qualityScore, or 1 when never scored). */
  w: number;
}
export type AttributeEvidence = Partial<Record<Polarity, Tally>>;

/** Everything the ranker knows about one product, already loaded. */
export interface RankableProduct {
  slug: string;
  category: string;
  subcategory?: string | null;
  priceCents: number | null;
  /**
   * The price only when it was checked recently enough to show (see lib/formatPrice.ts); null when it
   * is too old. Budget filters use this, so a product whose page says "Price unavailable" is never
   * included in an "under $50" result on the strength of an old price. When absent (older callers and
   * tests), priceCents is used. priceCents itself stays as recorded, since the ranker only compares
   * prices within one category snapshot.
   */
  currentPriceCents?: number | null;
  /** Distinct, substantive reviews on file (the visibility gate's own count). */
  qualifyingReviewCount: number;
  /** This app's own average, normalized to /5, or null when nothing is rated. */
  ratingAverage: number | null;
  evidence: Record<string, AttributeEvidence>;
}

/** A shopper's request, after their explicit filters have been applied. */
export interface RankScenario {
  /** Priority attributes in the order the shopper ranked them (most important first). */
  attributes: string[];
}

/** Same threshold as lib/matching/index.ts: fewer mentions than this is "not enough". */
export const MIN_MENTIONS_FOR_CONFIDENCE = 3;

const ZERO: Tally = { n: 0, w: 0 };
const tally = (e: AttributeEvidence | undefined, p: Polarity): Tally => e?.[p] ?? ZERO;

export function mentionCount(e: AttributeEvidence | undefined): number {
  return tally(e, "positive").n + tally(e, "negative").n + tally(e, "mixed").n;
}

export type AttributeLabel = "good_fit" | "trade_off" | "mixed" | "not_enough_reviews";

/** Same labelling rule as lib/matching/index.ts's labelForAggregate. */
export function labelFor(e: AttributeEvidence | undefined): AttributeLabel {
  if (mentionCount(e) < MIN_MENTIONS_FOR_CONFIDENCE) return "not_enough_reviews";
  const hasPositive = tally(e, "positive").n > 0;
  const hasNegative = tally(e, "negative").n > 0;
  if (hasPositive && hasNegative) return "mixed";
  if (hasPositive) return "good_fit";
  if (hasNegative) return "trade_off";
  return "mixed";
}

/**
 * The existing rule-based score (lib/matching/index.ts's computeInsightCore), reproduced from
 * aggregates: per distinct priority attribute, a good fit adds its positive weight, a trade-off
 * subtracts its negative weight, mixed evidence adds half of each side, and too little evidence
 * adds nothing. This is the baseline the trained ranker has to beat.
 */
export function baselineScore(product: RankableProduct, scenario: RankScenario): number {
  let score = 0;
  for (const attribute of new Set(scenario.attributes)) {
    const e = product.evidence[attribute];
    const label = labelFor(e);
    const pos = tally(e, "positive").w;
    const neg = tally(e, "negative").w;
    if (label === "good_fit") score += pos;
    else if (label === "trade_off") score -= neg;
    else if (label === "mixed") score += pos * 0.5 - neg * 0.5;
  }
  return score;
}

/** Importance of each priority by the position the shopper gave it. */
const POSITION_WEIGHTS = [1, 0.6, 0.4, 0.3, 0.2];
export const positionWeight = (index: number): number => POSITION_WEIGHTS[Math.min(index, POSITION_WEIGHTS.length - 1)];

export const FEATURE_NAMES = [
  "positiveRate",
  "negativeRate",
  "evidenceCoverage",
  "mentionShare",
  "topPriorityPositiveRate",
  "topPriorityNegativeRate",
  "ratingAverage",
  "reviewConfidence",
  "valueForMoney",
] as const;
export type FeatureName = (typeof FEATURE_NAMES)[number];
export type FeatureVector = Record<FeatureName, number>;

/** Category-wide context some features are measured against. */
export interface CategoryContext {
  /** Sorted ascending prices of the products being ranked (after filters). */
  sortedPrices: number[];
}

export function categoryContext(products: RankableProduct[]): CategoryContext {
  return {
    sortedPrices: products
      .map((p) => p.priceCents)
      .filter((v): v is number => typeof v === "number" && v > 0)
      .sort((a, b) => a - b),
  };
}

function pricePercentile(price: number | null, sortedPrices: number[]): number {
  if (price == null || sortedPrices.length === 0) return 0.5;
  let below = 0;
  for (const p of sortedPrices) if (p < price) below++;
  return below / sortedPrices.length;
}

/**
 * The features of one product for one shopper request. Every priority contributes in
 * proportion to how high the shopper ranked it. Rates are smoothed (+2) so that one review does
 * not read as 100%, and every count is of reviews that mention the attribute, which are
 * themselves already counted per review (not per sentence).
 */
export function scenarioFeatures(product: RankableProduct, scenario: RankScenario, ctx: CategoryContext): FeatureVector {
  const attributes = [...new Set(scenario.attributes)];
  let weightSum = 0;
  let pos = 0;
  let neg = 0;
  let coverage = 0;
  let share = 0;
  for (const [index, attribute] of attributes.entries()) {
    const e = product.evidence[attribute];
    const alpha = positionWeight(index);
    const n = mentionCount(e);
    const posN = tally(e, "positive").n;
    const negN = tally(e, "negative").n;
    weightSum += alpha;
    pos += alpha * (posN / (n + 2));
    neg += alpha * (negN / (n + 2));
    coverage += alpha * (Math.min(n, 10) / 10);
    share += alpha * Math.min(1, n / Math.max(1, product.qualifyingReviewCount));
  }
  const top = product.evidence[attributes[0]];
  const topN = mentionCount(top);
  const norm = weightSum || 1;
  return {
    positiveRate: pos / norm,
    negativeRate: neg / norm,
    evidenceCoverage: coverage / norm,
    mentionShare: share / norm,
    topPriorityPositiveRate: tally(top, "positive").n / (topN + 2),
    topPriorityNegativeRate: tally(top, "negative").n / (topN + 2),
    ratingAverage: (product.ratingAverage ?? 0) / 5,
    reviewConfidence: Math.min(1, Math.log10(product.qualifyingReviewCount + 1) / 2),
    valueForMoney: 1 - pricePercentile(product.priceCents, ctx.sortedPrices),
  };
}

export function toVector(features: FeatureVector): number[] {
  return FEATURE_NAMES.map((name) => features[name]);
}

// ---------------------------------------------------------------------------------------
// Shopper filters. Applied BEFORE any ranker, so no ranker can bring back an excluded product.
// ---------------------------------------------------------------------------------------

export interface ShopperFilters {
  /** Hard ceiling in cents. Products with no known price are excluded when set. */
  budgetCents?: number | null;
  category: string;
  /** Allowed subcategory values; when set, anything else is excluded. */
  subcategoryValues?: string[] | null;
}

export function applyFilters<T extends RankableProduct>(products: T[], filters: ShopperFilters): T[] {
  return products.filter((p) => {
    if (p.category !== filters.category) return false;
    const budgetPrice = p.currentPriceCents !== undefined ? p.currentPriceCents : p.priceCents;
    if (filters.budgetCents != null && !(budgetPrice != null && budgetPrice <= filters.budgetCents)) return false;
    if (filters.subcategoryValues && !(p.subcategory != null && filters.subcategoryValues.includes(p.subcategory))) return false;
    return true;
  });
}
