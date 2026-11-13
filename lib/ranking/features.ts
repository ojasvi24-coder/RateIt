import type { AggregateRating, Insight, Product, Review } from "@/lib/types";

/**
 * Small, named feature vector for one (product, shopper context) pair, consumed by the
 * one-off Python training script (scripts/ranker-train/) to fit a pairwise ranker, and by
 * lib/ranking/rankerGate.ts to re-rank with the learned weights if they ever beat the
 * existing weighted baseline. Field order here is the field order rankerWeights.json's
 * coefficients are keyed by; see FEATURE_ORDER.
 */
export interface RankerFeatures {
  /** The existing rule-based engine's own score (lib/matching/index.ts's computeInsight),
   * reused rather than recomputed: this is the current baseline's whole signal. */
  priorityMatchScore: number;
  /** Mean of this product's reviews' qualityScore (lib/matching/reviewQuality.ts), falling
   * back to the neutral 1 for any review without one, same convention as reviewWeight(). */
  meanQualityScore: number;
  /** 1 if in budget or no budget stated, 0 if over budget, 0.5 if price is simply unknown:
   * genuinely different from "in budget" or "over budget", never collapsed into either. */
  priceFitScore: number;
  /** This app's own computed aggregate rating (lib/ratings.ts), normalized to /5, 0 if
   * there is no rated evidence at all. */
  ratingAverage: number;
  /** log10(totalReviews + 1): confidence context, same role as in the existing matching
   * engine, never the primary signal on its own. */
  reviewCountConfidence: number;
}

export const FEATURE_ORDER: (keyof RankerFeatures)[] = [
  "priorityMatchScore",
  "meanQualityScore",
  "priceFitScore",
  "ratingAverage",
  "reviewCountConfidence",
];

function priceFit(product: Product, budgetCents: number | null): number {
  if (budgetCents == null) return 1;
  if (product.priceAmountCents == null) return 0.5;
  return product.priceAmountCents <= budgetCents ? 1 : 0;
}

export function extractFeatures(
  product: Product,
  insight: Insight,
  rating: AggregateRating,
  reviews: Review[],
  budgetCents: number | null,
): RankerFeatures {
  const qualityScores = reviews.map((r) => r.qualityScore ?? 1);
  const meanQualityScore = qualityScores.length
    ? qualityScores.reduce((a, b) => a + b, 0) / qualityScores.length
    : 1;

  return {
    priorityMatchScore: insight.score,
    meanQualityScore,
    priceFitScore: priceFit(product, budgetCents),
    ratingAverage: rating.average ?? 0,
    reviewCountConfidence: Math.log10(rating.totalReviews + 1),
  };
}

export function featuresToVector(features: RankerFeatures): number[] {
  return FEATURE_ORDER.map((key) => features[key]);
}
