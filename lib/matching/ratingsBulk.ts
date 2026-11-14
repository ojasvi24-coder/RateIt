import "server-only";
import { prisma, inBatches } from "@/lib/db";
import { Prisma } from "@/lib/generated/prisma/client";
import type { AggregateRating } from "@/lib/types";

interface RatingRow {
  productId: string;
  total: number;
  rated: number;
  average: number | null;
}

/**
 * Every product's aggregate rating, keyed by slug, computed IN the database. The previous
 * version fetched a (rating, ratingScale) row for every review of every product (about 7,000
 * rows for the Electronics list alone) on each /api/products call, which is the kind of
 * transfer that uses up a hosted database's network allowance. This returns one small row per
 * product instead.
 *
 * Same rule as lib/ratings.ts's computeAggregateRating: each rating is normalized to /5 using
 * its own ratingScale, reviews with no rating (or no positive scale) count in totalReviews but
 * not in the average or sampleSize, and the average is rounded to one decimal.
 */
export async function aggregateRatingsBySlug(slugs: string[]): Promise<Map<string, AggregateRating>> {
  const productRows = await inBatches(slugs, (chunk) =>
    prisma.product.findMany({ where: { slug: { in: chunk } }, select: { id: true, slug: true } }),
  );
  const slugByDbId = new Map(productRows.map((p) => [p.id, p.slug]));

  const statRows = await inBatches(
    productRows.map((p) => p.id),
    (chunk) =>
      prisma.$queryRaw<RatingRow[]>(Prisma.sql`
        select "productId",
               count(*)::int as total,
               count(*) filter (where rating is not null and "ratingScale" is not null and "ratingScale" > 0)::int as rated,
               avg((rating / "ratingScale") * 5)
                 filter (where rating is not null and "ratingScale" is not null and "ratingScale" > 0) as average
        from "Review"
        where "productId" = any(${chunk}::text[]) and status = 'published'
        group by "productId"`),
  );
  const statsByDbId = new Map(statRows.map((row) => [row.productId, row]));

  const result = new Map<string, AggregateRating>();
  for (const [dbId, slug] of slugByDbId) {
    const stats = statsByDbId.get(dbId);
    if (!stats) {
      result.set(slug, { average: null, sampleSize: 0, totalReviews: 0 });
    } else if (stats.rated === 0 || stats.average === null) {
      result.set(slug, { average: null, sampleSize: 0, totalReviews: stats.total });
    } else {
      result.set(slug, {
        average: Math.round(Number(stats.average) * 10) / 10,
        sampleSize: stats.rated,
        totalReviews: stats.total,
      });
    }
  }
  return result;
}
