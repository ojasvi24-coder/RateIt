import "server-only";
import { prisma } from "@/lib/db";
import { Prisma } from "@/lib/generated/prisma/client";
import { customerFacingWhere } from "@/lib/matching/eligibility";
import { isPriceFresh } from "@/lib/formatPrice";
import type { AttributeEvidence, Polarity, RankableProduct } from "@/lib/ranking/evidence";

/**
 * A compact, in-memory evidence index for one category: for every visible product, the numbers
 * the rankers need (price, review count, average rating, and per priority attribute how many
 * reviews mention it positively, negatively or mixed, with their quality weights).
 *
 * Building it costs three small SQL statements per category (products, one GROUP BY over
 * attribute mentions, one rating aggregate) and loads no review text. It is kept in memory for
 * TTL_MS per server instance, so ranking a category, or suggesting a better-fitting product on a
 * product page, costs ZERO database queries while it is warm. Concurrent requests share one
 * in-flight build. A community review write drops the entry for that product's category so the
 * next request sees it.
 */

const TTL_MS = 10 * 60 * 1000;

export interface IndexedProduct extends RankableProduct {
  name: string;
  brand: string;
  /** Published reviews on file, and how many of them carry a rating. */
  reviewTotal: number;
  ratedCount: number;
}
export interface CategoryIndex {
  category: string;
  builtAt: number;
  products: IndexedProduct[];
}

interface MentionRow {
  pid: string;
  attribute: string;
  polarity: string;
  n: number;
  w: number;
}
interface RatingRow {
  pid: string;
  average: number | null;
  total: number;
  rated: number;
}

const cache = new Map<string, { builtAt: number; promise: Promise<CategoryIndex> }>();

async function build(category: string): Promise<CategoryIndex> {
  const rows = await prisma.product.findMany({
    where: { category, ...customerFacingWhere() },
    select: { id: true, slug: true, name: true, brand: true, subcategory: true, priceAmountCents: true, priceObservedAt: true, qualifyingReviewCount: true },
    orderBy: { slug: "asc" },
  });
  if (rows.length === 0) return { category, builtAt: Date.now(), products: [] };

  const [mentions, ratings] = await Promise.all([
    prisma.$queryRaw<MentionRow[]>(Prisma.sql`
      select r."productId" as pid, m.attribute, m.polarity, count(*)::int as n,
             sum(coalesce(r."qualityScore", 1))::float as w
      from "ReviewAttributeMention" m
      join "Review" r on r.id = m."reviewId"
      join "Product" p on p.id = r."productId"
      where p.category = ${category} and r.status = 'published'
      group by r."productId", m.attribute, m.polarity`),
    prisma.$queryRaw<RatingRow[]>(Prisma.sql`
      select r."productId" as pid,
             count(*)::int as total,
             count(*) filter (where r.rating is not null and r."ratingScale" > 0)::int as rated,
             avg((r.rating / r."ratingScale") * 5) filter (where r.rating is not null and r."ratingScale" > 0) as average
      from "Review" r join "Product" p on p.id = r."productId"
      where p.category = ${category} and r.status = 'published'
      group by r."productId"`),
  ]);

  const evidence = new Map<string, Record<string, AttributeEvidence>>();
  for (const m of mentions) {
    const byAttribute = evidence.get(m.pid) ?? {};
    (byAttribute[m.attribute] ??= {})[m.polarity as Polarity] = { n: m.n, w: m.w };
    evidence.set(m.pid, byAttribute);
  }
  const ratingById = new Map(ratings.map((r) => [r.pid, r]));

  return {
    category,
    builtAt: Date.now(),
    products: rows.map((p) => {
      const rating = ratingById.get(p.id);
      const average = rating?.average ?? null;
      return {
        slug: p.slug,
        name: p.name,
        brand: p.brand,
        category,
        subcategory: p.subcategory,
        priceCents: p.priceAmountCents,
        currentPriceCents: isPriceFresh(p) ? p.priceAmountCents : null,
        qualifyingReviewCount: p.qualifyingReviewCount,
        ratingAverage: average != null ? Math.round(average * 10) / 10 : null,
        reviewTotal: rating?.total ?? 0,
        ratedCount: rating?.rated ?? 0,
        evidence: evidence.get(p.id) ?? {},
      };
    }),
  };
}

export async function getCategoryIndex(category: string): Promise<CategoryIndex> {
  const hit = cache.get(category);
  if (hit && Date.now() - hit.builtAt < TTL_MS) return hit.promise;
  const entry = { builtAt: Date.now(), promise: build(category) };
  cache.set(category, entry);
  // A failed build must not be cached for ten minutes.
  entry.promise.catch(() => {
    if (cache.get(category) === entry) cache.delete(category);
  });
  return entry.promise;
}

export function invalidateCategoryIndex(category?: string): void {
  if (category) cache.delete(category);
  else cache.clear();
}
