import "server-only";
import { prisma } from "@/lib/db";
import { getCategoryConfig } from "@/lib/matching/categories";
import { getCategoryIndex, type IndexedProduct } from "@/lib/catalog/categoryIndex";
import { loadImportedReviewPage, loadProductDetail, REVIEW_PAGE_SIZE } from "@/lib/products/detail";
import { listCommunityReviews, type CommunityReviewDto } from "@/lib/community/service";
import { insightFromEvidence } from "@/lib/ranking/insightFromEvidence";
import { rankProducts } from "@/lib/ranking/trained";
import { isSubstantiveReview } from "@/lib/catalog/reviewSubstance";
import { COMMUNITY_SOURCE_NAME, COMMUNITY_SOURCE_PROVIDER } from "@/lib/community/validation";
import type { PriorityKey } from "@/lib/types";

/**
 * Everything a product page reads, in one place, so the page and the Neon measurement script
 * run exactly the same code. Statements sent to the database for one view (index warm):
 *   - the product with its images and stored summary (visibility gate included),
 *   - the first page of imported reviews with their attribute mentions,
 *   - the first page of community reviews,
 *   - the caller's own review, only if they have one that is not on that first page.
 * The verdict, rating counts and "better fit" suggestion come from the in-memory category index
 * and cost nothing while it is warm. There is no per-product loop and no catalog scan.
 */
export async function loadProductPageData(slug: string, priorities: PriorityKey[] | null, authorKey: string | null) {
  const detail = await loadProductDetail(slug);
  if (!detail) return null;
  const { row, product } = detail;
  const config = getCategoryConfig(product.category);
  const chosen = priorities && priorities.length > 0 ? priorities : config.priorities.slice(0, 3).map((d) => d.key);
  const defs = chosen.map((key) => config.priorities.find((d) => d.key === key)!).filter(Boolean);

  const [index, imported, community] = await Promise.all([
    getCategoryIndex(product.category),
    loadImportedReviewPage(row.id, slug, 0),
    listCommunityReviews(row.id, authorKey, 0, REVIEW_PAGE_SIZE),
  ]);

  let own: CommunityReviewDto | null = community.reviews.find((r) => r.mine) ?? null;
  if (!own && authorKey) {
    const mineRow = await prisma.review.findFirst({
      where: { productId: row.id, authorKey, sourceProvider: COMMUNITY_SOURCE_PROVIDER, status: "published" },
      select: { id: true, rating: true, text: true, publishedAt: true, updatedAt: true, authorName: true },
    });
    if (mineRow) {
      own = {
        id: mineRow.id,
        rating: mineRow.rating ?? 0,
        text: mineRow.text,
        sourceName: COMMUNITY_SOURCE_NAME,
        createdAt: (mineRow.publishedAt ?? new Date()).toISOString(),
        editedAt: mineRow.updatedAt ? mineRow.updatedAt.toISOString() : null,
        mine: true,
        countsTowardComparisons: isSubstantiveReview(mineRow.text),
        authorName: mineRow.authorName,
      };
    }
  }
  const communityReviews = own && !community.reviews.some((r) => r.id === own!.id) ? [own, ...community.reviews] : community.reviews;

  // The product as the rankers see it. If the cached index predates this product (it was
  // built before the product became visible), fall back to what the row itself says.
  const entry: IndexedProduct = index.products.find((p) => p.slug === slug) ?? {
    slug,
    name: product.name,
    brand: product.brand,
    category: product.category,
    subcategory: product.subcategory ?? null,
    priceCents: row.priceAmountCents,
    qualifyingReviewCount: row.qualifyingReviewCount,
    ratingAverage: null,
    reviewTotal: 0,
    ratedCount: 0,
    evidence: {},
  };

  const refs = defs.map((d) => ({ key: d.key, attribute: d.attribute, label: d.label }));
  // Several priorities can share one attribute (Travel and Comfort both read "comfort"). The
  // shopper's own choices name it first, as in /api/rank, so the text says "comfort" when the
  // shopper asked about comfort.
  const labels = Object.fromEntries([...defs, ...config.priorities].reverse().map((d) => [d.attribute, d.label]));
  const ranked = rankProducts(index.products, { filters: { category: product.category }, scenario: { attributes: refs.map((r) => r.attribute) }, labels });
  const self = ranked.find((r) => r.slug === slug);
  const better = ranked.find((r) => r.slug !== slug && (self ? r.score > self.score : true));
  const betterFit = better ? index.products.find((p) => p.slug === better.slug) ?? null : null;

  return {
    row,
    product,
    config,
    priorities: chosen,
    insight: insightFromEvidence(entry, refs),
    entry,
    rating: { average: entry.ratingAverage, sampleSize: entry.ratedCount, totalReviews: entry.reviewTotal },
    betterFit: betterFit ? { slug: betterFit.slug, name: betterFit.name, brand: betterFit.brand } : null,
    imported,
    community: { reviews: communityReviews, hasMore: community.hasMore },
    explanations: self?.explanations ?? [],
  };
}
