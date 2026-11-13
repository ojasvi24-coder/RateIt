import { isUsableImage } from "@/lib/catalog/imageRules";
import "server-only";
import { prisma } from "@/lib/db";
import { getAllCategoryConfigs } from "@/lib/matching/categories";
import { customerFacingWhere } from "@/lib/matching/eligibility";
import { aggregateRatingsBySlug } from "@/lib/matching/ratingsBulk";
import type { CategoryId, SourceType } from "@/lib/types";
import type { Prisma } from "@/lib/generated/prisma/client";

export interface CatalogStats {
  totalProducts: number;
  totalReviews: number;
  sourceTypeCounts: Record<SourceType, number>;
  categoryCounts: Record<CategoryId, number>;
}

/**
 * Real counts from the live database, never a fabricated "coverage" claim. Used on the
 * homepage and elsewhere to describe what is actually connected (this app's own stored
 * reviews) without implying a live Amazon/Google/Reddit feed that does not exist.
 */
export async function getCatalogStats(): Promise<CatalogStats> {
  const [totalProducts, totalReviews, bySource, byCategory] = await Promise.all([
    prisma.product.count({ where: customerFacingWhere() }),
    prisma.review.count({ where: { product: customerFacingWhere() } }),
    prisma.review.groupBy({
      by: ["sourceType"],
      where: { product: customerFacingWhere() },
      _count: { _all: true },
    }),
    prisma.product.groupBy({
      by: ["category"],
      where: customerFacingWhere(),
      _count: { _all: true },
    }),
  ]);

  const sourceTypeCounts: Record<SourceType, number> = {
    marketplace: 0,
    forum: 0,
    video: 0,
    creator: 0,
  };
  for (const row of bySource) {
    sourceTypeCounts[row.sourceType as SourceType] = row._count._all;
  }

  const categoryCounts: Record<CategoryId, number> = Object.fromEntries(
    getAllCategoryConfigs().map((cfg) => [cfg.category, 0]),
  );
  for (const row of byCategory) {
    categoryCounts[row.category as CategoryId] = row._count._all;
  }

  return { totalProducts, totalReviews, sourceTypeCounts, categoryCounts };
}

export interface PopulatedCategory {
  category: CategoryId;
  label: string;
  count: number;
}

/**
 * Only the categories a shopper can actually browse into: published, U.S.-eligible, real
 * products that have at least one real review on file. Every category-picking surface
 * (nav, homepage tiles, /find's category picker, the comparison picker, search
 * suggestions) reads from this instead of the full static category config list, so an
 * empty category (common right now: most of the 9 configured categories have zero real
 * products) is never shown as something to click into. Order matches
 * getAllCategoryConfigs(), not count, for a stable, predictable UI order.
 */
export async function getPopulatedCategories(): Promise<PopulatedCategory[]> {
  const rows = await prisma.product.findMany({
    where: { ...customerFacingWhere(), reviews: { some: {} } },
    select: { category: true },
  });
  const counts = new Map<string, number>();
  for (const row of rows) {
    counts.set(row.category, (counts.get(row.category) ?? 0) + 1);
  }
  return getAllCategoryConfigs()
    .map((cfg) => ({ category: cfg.category, label: cfg.label, count: counts.get(cfg.category) ?? 0 }))
    .filter((c) => c.count > 0);
}

type ProductRow = Prisma.ProductGetPayload<{ include: { images: true } }>;

function mapProductRow(row: ProductRow) {
  return {
    id: row.slug,
    name: row.name,
    brand: row.brand,
    priceText: row.priceText,
    summary: row.summary,
    category: row.category as CategoryId,
    status: row.status as "draft" | "published",
    specs: row.specsJson ? (JSON.parse(row.specsJson) as Record<string, string>) : null,
    // Only images that can actually be shown: not a placeholder, not flagged broken.
    images: row.images.filter(isUsableImage).map((img) => ({
      id: img.id,
      url: img.url,
      kind: img.kind as "official" | "customer" | "placeholder",
      attribution: img.attribution,
      sourceUrl: img.sourceUrl,
      verified: img.verified,
    })),
    dataOrigin: row.dataOrigin,
    availabilityCountry: row.availabilityCountry,
    priceCurrency: row.priceCurrency,
    priceAmountCents: row.priceAmountCents,
    priceObservedAt: row.priceObservedAt ? row.priceObservedAt.toISOString() : null,
    retailerRatingAverage: row.retailerRatingAverage,
    retailerRatingCount: row.retailerRatingCount,
    retailerRatingSource: row.retailerRatingSource,
    retailerRatingObservedAt: row.retailerRatingObservedAt
      ? row.retailerRatingObservedAt.toISOString()
      : null,
  };
}

/**
 * Homepage "Most reviewed" section. Ranks by this app's own distinct, eligible review
 * count (never a retailer's own aggregate total, which is reported separately and labeled
 * as such), not by a star average, since a 5/5 average from a single review is not a
 * credible "featured" signal at this catalog's scale (most real imported products have
 * only 1-2 reviews). minReviews is a floor, not a target: if fewer than `limit` products
 * clear it, this returns fewer cards rather than padding the result with thin-evidence
 * products.
 */
export async function getMostReviewed(limit: number, minReviews: number) {
  const products = await prisma.product.findMany({
    where: customerFacingWhere(),
    orderBy: { name: "asc" },
    include: { images: true },
  });
  const ratingsBySlug = await aggregateRatingsBySlug(products.map((p) => p.slug));
  const withRatings = products
    .map((row) => ({
      product: mapProductRow(row),
      rating: ratingsBySlug.get(row.slug) ?? { average: null, sampleSize: 0, totalReviews: 0 },
    }))
    .filter((row) => row.rating.totalReviews >= minReviews);
  return withRatings
    .sort((a, b) => b.rating.totalReviews - a.rating.totalReviews || (b.rating.average ?? 0) - (a.rating.average ?? 0))
    .slice(0, limit);
}

/** Products with a real (non-placeholder) photo, for the homepage's photo collage. Most of
 * the catalog has no photo at all (see DECISIONS.md), so this samples only from the
 * minority that do rather than padding the collage with illustration placeholders. */
export async function getProductsWithPhotos(limit: number) {
  const products = await prisma.product.findMany({
    where: { ...customerFacingWhere(), images: { some: { kind: "official" } } },
    orderBy: { name: "asc" },
    include: { images: true },
    take: limit,
  });
  return products.map(mapProductRow);
}
