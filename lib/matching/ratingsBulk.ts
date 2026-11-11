import "server-only";
import { prisma, inBatches } from "@/lib/db";
import { computeAggregateRating } from "@/lib/ratings";
import type { AggregateRating } from "@/lib/types";

/**
 * Computes every product's aggregate rating in a couple of bulk queries, keyed by slug.
 * The naive version of this (call getAggregateRating, which runs its own two queries, once
 * per product) was fine against a handful of fixture products but took tens of seconds, and
 * for getTopProducts's old unbounded "fetch everyone then slice" shape sometimes over a
 * minute, against the real imported catalog (a single category can now hold 1,000+
 * products). Used by app/api/products/route.ts and lib/catalogStats.ts's getTopProducts.
 */
export async function aggregateRatingsBySlug(slugs: string[]): Promise<Map<string, AggregateRating>> {
  const productRows = await inBatches(slugs, (chunk) =>
    prisma.product.findMany({ where: { slug: { in: chunk } }, select: { id: true, slug: true } }),
  );
  const slugByDbId = new Map(productRows.map((p) => [p.id, p.slug]));

  const reviewRows = await inBatches(productRows.map((p) => p.id), (chunk) =>
    prisma.review.findMany({
      where: { productId: { in: chunk } },
      select: { productId: true, rating: true, ratingScale: true },
    }),
  );

  const reviewsByDbId = new Map<string, { rating: number | null; ratingScale: number | null }[]>();
  for (const row of reviewRows) {
    const list = reviewsByDbId.get(row.productId);
    if (list) list.push(row);
    else reviewsByDbId.set(row.productId, [row]);
  }

  const result = new Map<string, AggregateRating>();
  for (const [dbId, slug] of slugByDbId) {
    result.set(slug, computeAggregateRating(reviewsByDbId.get(dbId) ?? []));
  }
  return result;
}
