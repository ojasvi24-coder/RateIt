import { prisma } from "@/lib/db";
import { getMinQualifyingReviews } from "@/lib/catalog/config";
import { countDistinctSubstantive } from "@/lib/catalog/reviewSubstance";
import { evidenceStrength, sortByEvidenceStrength } from "@/lib/catalog/evidence";
import { HIDDEN_REASON_LABELS, hiddenReasons, type HiddenReason } from "@/lib/matching/eligibility";

/**
 * One definition of "can this product be compared", shared by the picker (via the shared
 * catalog filter), the stale-link check, and the AI comparison endpoint. A product is
 * comparable when it passes the same catalog eligibility gate AND the distinct,
 * substantive review texts the comparison can actually retrieve for it number at least the
 * catalog threshold. That count is taken fresh from the review rows (after the same
 * substance and de-duplication rules the catalog uses), per product, never from an
 * attribute-keyword tally.
 */

export type ComparisonBlock = HiddenReason | "not_found" | "too_few_retrievable_reviews";

export interface ComparisonAvailability {
  id: string;
  name: string | null;
  category: string | null;
  comparable: boolean;
  block?: ComparisonBlock;
  /** Plain-language reason, safe to show a shopper. */
  message?: string;
  distinctSubstantiveReviews: number;
  required: number;
}

const BLOCK_MESSAGES: Record<ComparisonBlock, string> = {
  not_found: "This product is no longer in the catalog.",
  not_published: "This product is no longer listed.",
  fictional_seed: "This product is not available.",
  not_us_verified: "This product's U.S. availability could not be verified.",
  no_valid_usd_price: "This product no longer has a verified USD price.",
  no_working_image: "This product no longer has a working image.",
  too_few_reviews: "This product does not have enough detailed reviews yet.",
  too_few_retrievable_reviews: "This product does not have enough detailed reviews to compare yet.",
};

/** Checks each slug independently. Order of the input is preserved. */
export async function checkComparisonAvailability(slugs: string[]): Promise<ComparisonAvailability[]> {
  const required = getMinQualifyingReviews();
  const rows = await prisma.product.findMany({
    where: { slug: { in: slugs } },
    include: { images: true, reviews: { select: { text: true } } },
  });
  const bySlug = new Map(rows.map((r) => [r.slug, r]));

  return slugs.map((id): ComparisonAvailability => {
    const row = bySlug.get(id);
    if (!row) {
      return { id, name: null, category: null, comparable: false, block: "not_found", message: BLOCK_MESSAGES.not_found, distinctSubstantiveReviews: 0, required };
    }
    const distinct = countDistinctSubstantive(row.reviews);
    const reasons = hiddenReasons(row);
    // The stored count behind the catalog gate and the live count here must agree; if the
    // stored one is stale, the live count still decides comparability.
    const staleStoredCount = reasons.length === 1 && reasons[0] === "too_few_reviews" && distinct >= required;
    const blockingReasons = staleStoredCount ? [] : reasons;
    if (blockingReasons.length > 0) {
      const block = blockingReasons[0];
      return { id, name: row.name, category: row.category, comparable: false, block, message: BLOCK_MESSAGES[block], distinctSubstantiveReviews: distinct, required };
    }
    if (distinct < required) {
      return { id, name: row.name, category: row.category, comparable: false, block: "too_few_retrievable_reviews", message: BLOCK_MESSAGES.too_few_retrievable_reviews, distinctSubstantiveReviews: distinct, required };
    }
    return { id, name: row.name, category: row.category, comparable: true, distinctSubstantiveReviews: distinct, required };
  });
}

export { HIDDEN_REASON_LABELS };

// ---------------------------------------------------------------------------------------
// Excerpt selection for the model
// ---------------------------------------------------------------------------------------

export interface ExcerptCandidate {
  id: string;
  text: string;
  rating?: number;
  ratingScale?: number;
  sourceType: string;
  verifiedPurchase: boolean | null;
  helpfulVotes: number | null;
  qualityScore: number | null;
  attributeMentions: readonly { attribute: string; polarity: string }[];
}

export const MAX_EXCERPTS_PER_PRODUCT = 5;
export const MAX_EXCERPT_CHARS = 350;

function isLowRated(review: ExcerptCandidate): boolean {
  if (review.rating == null || !review.ratingScale) return false;
  return (review.rating / review.ratingScale) * 5 <= 2.5;
}

/**
 * A small set of the strongest excerpts for one product. Reviews that talk about the
 * shopper's priority attributes come first; when too few do, the strongest remaining
 * substantive reviews fill in, so a product that qualifies is never sent to the model with
 * "no reviews". One low-rated review is kept when there is one, so the model sees a real
 * drawback and not only praise. Every returned review is substantive and distinct.
 */
export function selectComparisonExcerpts(
  reviews: ExcerptCandidate[],
  priorityAttributes: Set<string>,
  limit = MAX_EXCERPTS_PER_PRODUCT,
): ExcerptCandidate[] {
  const seen = new Set<string>();
  const usable: ExcerptCandidate[] = [];
  for (const review of sortByEvidenceStrength(reviews)) {
    if (evidenceStrength(review) < 100) continue; // below the substantive tier
    const key = review.text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
    if (seen.has(key)) continue;
    seen.add(key);
    usable.push(review);
  }

  const onPriority = usable.filter((r) => r.attributeMentions.some((m) => priorityAttributes.has(m.attribute)));
  const rest = usable.filter((r) => !onPriority.includes(r));
  const ordered = [...onPriority, ...rest];

  const picked = ordered.slice(0, limit);
  const lowRated = ordered.find(isLowRated);
  if (lowRated && !picked.includes(lowRated) && picked.length > 0) {
    picked[picked.length - 1] = lowRated;
  }
  return picked;
}

export function truncateExcerpt(text: string, max = MAX_EXCERPT_CHARS): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max).trimEnd()}...` : clean;
}
