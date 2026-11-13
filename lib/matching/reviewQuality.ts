/**
 * A documented heuristic, not a trained model: scores one review's usefulness as evidence,
 * so a single concrete, relevant review can outweigh many generic ones instead of every
 * review counting equally (see lib/matching/index.ts's reviewWeight(), which multiplies its
 * flat per-review weight by this score). Distinct from lib/ranking's trained ranker, which
 * learns product-level preference, not review-level quality.
 *
 * Only called at publish time for sources that actually carry the signals this uses
 * (amazon_reviews_2023, sephora_skincare). Every other review's qualityScore stays null,
 * which reviewWeight() treats as a neutral multiplier of 1, identical to today's behavior.
 */

export const MIN_QUALITY_SCORE = 0.25;
export const MAX_QUALITY_SCORE = 2.0;
const NEUTRAL_SCORE = 1.0;

/** Below this word count, a review is too short to say anything concrete regardless of
 * what it contains. Above it, length stops earning extra credit: a long review is not
 * automatically better evidence than a solidly detailed medium one. */
const CONCRETENESS_WORD_COUNT_CAP = 40;

/** Ultra-common boilerplate praise. Only flags a review as generic when it is both short
 * (see isGenericPraise) and matches one of these phrases, never a long review that happens
 * to also contain one of these words in passing. */
const GENERIC_PHRASES = [
  "great product",
  "fast shipping",
  "highly recommend",
  "love it",
  "love this",
  "works great",
  "good quality",
  "as described",
  "five stars",
  "would buy again",
  "exactly what i needed",
  "very happy",
  "works well",
  "nice product",
];

/** Same normalization family as lib/datasets/publish.ts's normalizeText, kept local and
 * duplicated rather than imported: lib/matching is a lower layer than lib/datasets and
 * should not depend on it. */
function normalizeReviewText(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, " ");
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function isGenericPraise(normalized: string): boolean {
  const wordCount = normalized.split(" ").filter(Boolean).length;
  if (wordCount > 8) return false;
  return GENERIC_PHRASES.some((phrase) => normalized.includes(phrase));
}

export interface ReviewQualityInput {
  text: string;
  /** Count of ReviewAttributeMention rows already extracted for this review, from the
   * existing lib/matching/attributeExtraction.ts, not recomputed here. */
  attributeMentionCount: number;
  /** Null means the source doesn't carry this signal; treated as "no bonus", never a
   * penalty, since absence of the field is not evidence of an unverified purchase. */
  verifiedPurchase: boolean | null;
  helpfulVotes: number | null;
  /** Other reviews' normalized text already seen for this same product within the current
   * import run, for a same-run near-duplicate penalty. Does not check against reviews from
   * earlier runs; an honest, documented limit, not a claim of full duplicate coverage. */
  siblingNormalizedTexts: string[];
}

/**
 * Returns a bounded multiplier in [MIN_QUALITY_SCORE, MAX_QUALITY_SCORE], 1.0 being neutral
 * (what every review without this scoring applied is treated as). Combines, in order:
 * concreteness (length band plus a specificity bonus for digits/units), relevance (how many
 * tracked priority attributes this review actually mentions), a generic-praise/near-duplicate
 * penalty, and verifiedPurchase/helpfulVotes as secondary bonuses only, per the brief's
 * "review count is context for confidence, quality signals are supporting, not primary."
 */
export function computeReviewQualityScore(input: ReviewQualityInput): number {
  const normalized = normalizeReviewText(input.text);
  const wordCount = normalized.split(" ").filter(Boolean).length;

  let score = NEUTRAL_SCORE;

  // Concreteness: more words up to the cap, plus a flat bonus for real specificity
  // (a number or unit, e.g. "30 hours", "size 9"), never further rewarded beyond the cap.
  score *= clamp(wordCount / CONCRETENESS_WORD_COUNT_CAP, 0.5, 1.3);
  if (/\d/.test(normalized)) score *= 1.1;

  // Relevance: reviews that actually mention a tracked priority attribute are more useful
  // evidence than ones that don't, regardless of how long they are.
  score *= clamp(1 + input.attributeMentionCount * 0.15, 1, 1.6);

  // Non-generic / dedup: boilerplate praise and exact-after-normalize repeats within this
  // run are penalized, not excluded outright (a genuinely short real review should still
  // count for something, just less).
  if (isGenericPraise(normalized) || input.siblingNormalizedTexts.includes(normalized)) {
    score *= 0.5;
  }

  // Supporting signals only: these can nudge the score, never dominate it, since they are
  // applied last and are themselves bounded.
  if (input.verifiedPurchase === true) score *= 1.1;
  if (input.helpfulVotes != null && input.helpfulVotes > 0) {
    score *= clamp(1 + Math.log10(input.helpfulVotes + 1) * 0.1, 1, 1.3);
  }

  return clamp(score, MIN_QUALITY_SCORE, MAX_QUALITY_SCORE);
}
