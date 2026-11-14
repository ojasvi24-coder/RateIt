import "server-only";
import { prisma } from "@/lib/db";
import { customerFacingWhere } from "@/lib/matching/eligibility";
import { mapProduct, mapReview } from "@/lib/matching";
import { COMMUNITY_SOURCE_PROVIDER } from "@/lib/community/validation";
import type { Review } from "@/lib/types";

/**
 * What a product page reads from the database, and nothing more:
 *  - the product, its images and its stored AI summary, in one read that also applies the
 *    visibility gate (an ineligible product simply is not found),
 *  - one page of imported reviews, with attribute mentions, only when the page or a "show more"
 *    asks for it.
 * Category-level information (rating counts, the evidence behind the verdict, the "better fit"
 * suggestion) comes from the in-memory category index (lib/catalog/categoryIndex.ts), which costs
 * no query while warm. Community reviews are read separately (lib/community/service.ts).
 */

export const REVIEW_PAGE_SIZE = 6;

export async function loadProductDetail(slug: string) {
  const row = await prisma.product.findFirst({
    where: { slug, ...customerFacingWhere() },
    include: { images: true, aiSummary: true },
  });
  if (!row) return null;
  return { row, product: mapProduct(row) };
}

/** A page of the product's imported (non-community) reviews, strongest first. */
export async function loadImportedReviewPage(
  productDbId: string,
  slug: string,
  page: number,
  stars?: number | null,
): Promise<{ reviews: Review[]; hasMore: boolean }> {
  const rows = await prisma.review.findMany({
    where: {
      productId: productDbId,
      status: "published",
      sourceProvider: { not: COMMUNITY_SOURCE_PROVIDER },
      // Every imported source here rates out of 5; a star filter selects that rounded bucket.
      ...(stars ? { ratingScale: 5, rating: { gte: stars - 0.5, lt: stars + 0.5 } } : {}),
    },
    orderBy: [{ qualityScore: { sort: "desc", nulls: "last" } }, { publishedAt: "desc" }, { id: "asc" }],
    skip: page * REVIEW_PAGE_SIZE,
    take: REVIEW_PAGE_SIZE + 1,
    include: { attributeMentions: true },
  });
  return {
    reviews: rows.slice(0, REVIEW_PAGE_SIZE).map((row) => mapReview({ ...row, media: [] }, slug)),
    hasMore: rows.length > REVIEW_PAGE_SIZE,
  };
}
