import "server-only";
import { prisma } from "@/lib/db";
import { getAllCategoryConfigs } from "@/lib/matching/categories";
import type { CategoryId, SourceType } from "@/lib/types";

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
    prisma.product.count({ where: { status: "published" } }),
    prisma.review.count({ where: { product: { status: "published" } } }),
    prisma.review.groupBy({
      by: ["sourceType"],
      where: { product: { status: "published" } },
      _count: { _all: true },
    }),
    prisma.product.groupBy({
      by: ["category"],
      where: { status: "published" },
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

export async function getTopProducts(limit: number) {
  const products = await prisma.product.findMany({
    where: { status: "published" },
    orderBy: { name: "asc" },
    include: { images: true },
  });
  const { getAggregateRating } = await import("@/lib/matching");
  const withRatings = await Promise.all(
    products.map(async (row) => ({
      product: {
        id: row.slug,
        name: row.name,
        brand: row.brand,
        priceText: row.priceText,
        summary: row.summary,
        category: row.category as CategoryId,
        status: row.status as "draft" | "published",
        specs: row.specsJson ? (JSON.parse(row.specsJson) as Record<string, string>) : null,
        images: row.images.map((img) => ({
          id: img.id,
          url: img.url,
          kind: img.kind as "official" | "customer" | "placeholder",
          attribution: img.attribution,
          sourceUrl: img.sourceUrl,
          verified: img.verified,
        })),
      },
      rating: await getAggregateRating(row.slug),
    })),
  );
  return withRatings
    .sort((a, b) => (b.rating.average ?? 0) - (a.rating.average ?? 0))
    .slice(0, limit);
}
