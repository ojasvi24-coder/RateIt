import { isSubstantiveReview } from "@/lib/catalog/reviewSubstance";

/**
 * How strong one review is as evidence, so every place that has to pick "a few of the
 * reviews" (the AI summary sample, the assistant's grounding sample, the order reviews are
 * listed in) picks the same ones. Higher is stronger.
 *
 * Order of importance: a substantive review always outranks one that is not; then the
 * review's quality score (concreteness, relevance, de-duplication) weighted up by how many
 * tracked attributes it mentions; verified purchase and helpful votes only break ties
 * between otherwise similar reviews. Reviews without a stored quality score (sources the
 * scorer was never run on) count as a neutral 1, the same as lib/matching/index.ts does.
 */

export interface EvidenceInput {
  text: string;
  attributeMentions: readonly unknown[];
  qualityScore: number | null;
  verifiedPurchase: boolean | null;
  helpfulVotes: number | null;
}

const SUBSTANTIVE_TIER = 100;

export function evidenceStrength(review: EvidenceInput): number {
  const tier = isSubstantiveReview(review.text) ? SUBSTANTIVE_TIER : 0;
  const mentions = Math.min(review.attributeMentions.length, 4);
  const base = (review.qualityScore ?? 1) * (1 + 0.15 * mentions);
  const verified = review.verifiedPurchase === true ? 0.1 : 0;
  const helpful = review.helpfulVotes && review.helpfulVotes > 0 ? Math.min(0.3, Math.log10(review.helpfulVotes + 1) * 0.1) : 0;
  return tier + base + verified + helpful;
}

/** Strongest first. Stable: reviews of equal strength keep their incoming order. */
export function sortByEvidenceStrength<T extends EvidenceInput>(reviews: readonly T[]): T[] {
  return reviews
    .map((review, index) => ({ review, index, strength: evidenceStrength(review) }))
    .sort((a, b) => b.strength - a.strength || a.index - b.index)
    .map((entry) => entry.review);
}

/** The `limit` strongest reviews, trimmed so a long review cannot crowd out the rest. */
export function strongestReviews<T extends EvidenceInput>(reviews: readonly T[], limit: number): T[] {
  return sortByEvidenceStrength(reviews).slice(0, limit);
}
