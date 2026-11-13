import type { Prisma } from "@/lib/generated/prisma/client";
import { getMinQualifyingReviews } from "@/lib/catalog/config";
import { isUsableImage, usableImageWhere, type ImageLike } from "@/lib/catalog/imageRules";

/**
 * The single choke point for "is this product allowed on a customer-facing surface." A
 * product is eligible only when it has ALL of:
 *   1. published status, real (not fictional seed) data, verified U.S. availability;
 *   2. a verified, positive USD price;
 *   3. at least one working, non-placeholder image (static rules plus the broken flag set
 *      by scripts/check-product-images.ts);
 *   4. at least getMinQualifyingReviews() (default 5) distinct, substantive reviews, stored
 *      in Product.qualifyingReviewCount by lib/catalog/refreshEligibility.ts.
 * Used by every read path that serves a shopper (category pages, search, recommendations,
 * compare, product pages and their static params, the AI assistant, catalog stats), so
 * eligibility can never drift into scattered ad hoc checks. See CLAUDE.md rules 3 and 4.
 * Source records of ineligible products stay in the database for repair and re-import.
 *
 * customerFacingWhere() and isCustomerFacingEligible() must stay equivalent:
 * scripts/catalog-audit.ts checks that they agree on every product.
 */
export function customerFacingWhere(): Prisma.ProductWhereInput {
  return {
    status: "published",
    dataOrigin: { not: "fictional_seed" },
    availabilityCountry: "US",
    priceCurrency: "USD",
    priceAmountCents: { gt: 0 },
    qualifyingReviewCount: { gte: getMinQualifyingReviews() },
    images: { some: usableImageWhere() },
  };
}

export interface EligibilityInput {
  status: string;
  dataOrigin: string;
  availabilityCountry: string | null;
  priceCurrency: string | null;
  priceAmountCents: number | null;
  qualifyingReviewCount: number;
  images: ImageLike[];
}

/** Why a product is hidden, in a fixed order of checks. */
export type HiddenReason =
  | "not_published"
  | "fictional_seed"
  | "not_us_verified"
  | "no_valid_usd_price"
  | "no_working_image"
  | "too_few_reviews";

export const HIDDEN_REASON_LABELS: Record<HiddenReason, string> = {
  not_published: "Not published (draft)",
  fictional_seed: "Fictional demo data",
  not_us_verified: "U.S. availability not verified",
  no_valid_usd_price: "No valid positive USD price",
  no_working_image: "No working, non-placeholder image",
  too_few_reviews: "Fewer than the required distinct, substantive reviews",
};

/** Every failing check, in order. Empty means eligible. */
export function hiddenReasons(product: EligibilityInput): HiddenReason[] {
  const reasons: HiddenReason[] = [];
  if (product.status !== "published") reasons.push("not_published");
  if (product.dataOrigin === "fictional_seed") reasons.push("fictional_seed");
  if (product.availabilityCountry !== "US") reasons.push("not_us_verified");
  if (!(product.priceCurrency === "USD" && product.priceAmountCents !== null && product.priceAmountCents > 0)) {
    reasons.push("no_valid_usd_price");
  }
  if (!product.images.some(isUsableImage)) reasons.push("no_working_image");
  if (product.qualifyingReviewCount < getMinQualifyingReviews()) reasons.push("too_few_reviews");
  return reasons;
}

export function isCustomerFacingEligible(product: EligibilityInput): boolean {
  return hiddenReasons(product).length === 0;
}
