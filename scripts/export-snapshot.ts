import "dotenv/config";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { prisma } from "../lib/db";
import { measureQueries } from "../lib/dbStats";
import { customerFacingWhere } from "../lib/matching/eligibility";
import { Prisma } from "../lib/generated/prisma/client";

/**
 * ONE bounded read of data already in the database, saved to .cache/snapshot/ so that ranker
 * training, ranker evaluation, prompt evaluation and review checks all reuse it instead of
 * going back to Neon. It reads, in total, a handful of statements:
 *   1. the visible catalog (one row per product, with its first image),
 *   2. one GROUP BY over review attribute mentions (counts and quality weights per product,
 *      attribute and polarity),
 *   3. one aggregate of ratings,
 *   4. the reviews of a small stratified sample of products (for excerpts), with mentions.
 * It writes nothing to the database and processes no reviews beyond counting them.
 *
 *   npm run catalog:snapshot
 *
 * The output contains review text from the datasets (local, non-commercial use only), so it is
 * gitignored; tests use small hand-written fixtures instead.
 */

const SAMPLE_PLAN: Record<string, number> = {
  electronics: 20,
  headphones: 8,
  gaming_toys_hobbies: 4,
  home_kitchen: 4,
  clothing_accessories: 2,
  beauty_personal_care: 2,
};

interface MentionRow {
  pid: string;
  attribute: string;
  polarity: string;
  n: number;
  w: number;
}
interface RatingRow {
  pid: string;
  total: number;
  rated: number;
  average: number | null;
}

async function main(): Promise<void> {
  const { result, statements } = await measureQueries(async () => {
    const products = await prisma.product.findMany({
      where: customerFacingWhere(),
      select: {
        id: true,
        slug: true,
        category: true,
        subcategory: true,
        name: true,
        brand: true,
        priceAmountCents: true,
        priceText: true,
        priceObservedAt: true,
        qualifyingReviewCount: true,
        retailerRatingAverage: true,
        retailerRatingCount: true,
        specsJson: true,
        reviewVersion: true,
        images: { select: { url: true }, take: 1 },
      },
      orderBy: { slug: "asc" },
    });

    const mentions = await prisma.$queryRaw<MentionRow[]>(Prisma.sql`
      select r."productId" as pid, m.attribute, m.polarity,
             count(*)::int as n, sum(coalesce(r."qualityScore", 1))::float as w
      from "ReviewAttributeMention" m
      join "Review" r on r.id = m."reviewId"
      where r.status = 'published'
      group by r."productId", m.attribute, m.polarity`);

    const ratings = await prisma.$queryRaw<RatingRow[]>(Prisma.sql`
      select "productId" as pid, count(*)::int as total,
             count(*) filter (where rating is not null and "ratingScale" > 0)::int as rated,
             avg((rating / "ratingScale") * 5) filter (where rating is not null and "ratingScale" > 0) as average
      from "Review" where status = 'published' group by "productId"`);

    // Stratified sample: evenly spaced products within each category (slug order).
    const sampleIds: string[] = [];
    for (const [category, count] of Object.entries(SAMPLE_PLAN)) {
      const inCategory = products.filter((p) => p.category === category && p.qualifyingReviewCount >= 8);
      const step = Math.max(1, Math.floor(inCategory.length / count));
      for (let i = 0, taken = 0; i < inCategory.length && taken < count; i += step, taken++) sampleIds.push(inCategory[i].id);
    }
    const sampleReviews = await prisma.review.findMany({
      where: { productId: { in: sampleIds }, status: "published" },
      select: {
        id: true,
        productId: true,
        text: true,
        rating: true,
        ratingScale: true,
        verifiedPurchase: true,
        helpfulVotes: true,
        qualityScore: true,
        sourceProvider: true,
        attributeMentions: { select: { attribute: true, polarity: true } },
      },
    });

    return { products, mentions, ratings, sampleIds, sampleReviews };
  });

  const ratingById = new Map(result.ratings.map((r) => [r.pid, r]));
  const evidenceById = new Map<string, Record<string, Record<string, { n: number; w: number }>>>();
  for (const m of result.mentions) {
    const byAttr = evidenceById.get(m.pid) ?? {};
    (byAttr[m.attribute] ??= {})[m.polarity] = { n: m.n, w: m.w };
    evidenceById.set(m.pid, byAttr);
  }
  const slugById = new Map(result.products.map((p) => [p.id, p.slug]));

  const snapshot = {
    generatedAt: new Date().toISOString(),
    statementsUsed: statements,
    products: result.products.map((p) => {
      const rating = ratingById.get(p.id);
      return {
        slug: p.slug,
        category: p.category,
        subcategory: p.subcategory,
        name: p.name,
        brand: p.brand,
        priceCents: p.priceAmountCents,
        priceText: p.priceText,
        priceObservedAt: p.priceObservedAt?.toISOString() ?? null,
        qualifyingReviewCount: p.qualifyingReviewCount,
        retailerRatingAverage: p.retailerRatingAverage,
        retailerRatingCount: p.retailerRatingCount,
        specs: p.specsJson ? (JSON.parse(p.specsJson) as Record<string, string>) : null,
        reviewVersion: p.reviewVersion,
        imageUrl: p.images[0]?.url ?? null,
        ratingAverage: rating?.average != null ? Math.round(rating.average * 10) / 10 : null,
        ratedCount: rating?.rated ?? 0,
        totalReviews: rating?.total ?? 0,
        evidence: evidenceById.get(p.id) ?? {},
      };
    }),
    sampleSlugs: result.sampleIds.map((id) => slugById.get(id)),
    sampleReviews: result.sampleReviews.map((r) => ({
      id: r.id,
      slug: slugById.get(r.productId),
      text: r.text,
      rating: r.rating,
      ratingScale: r.ratingScale,
      verifiedPurchase: r.verifiedPurchase,
      helpfulVotes: r.helpfulVotes,
      qualityScore: r.qualityScore,
      sourceProvider: r.sourceProvider,
      mentions: r.attributeMentions,
    })),
  };

  const dir = path.join(".cache", "snapshot");
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "catalog-snapshot.json");
  writeFileSync(file, JSON.stringify(snapshot));
  console.log(
    JSON.stringify(
      {
        file,
        products: snapshot.products.length,
        sampleProducts: snapshot.sampleSlugs.length,
        sampleReviews: snapshot.sampleReviews.length,
        mentionAggregateRows: result.mentions.length,
        sqlStatementsUsed: statements,
      },
      null,
      2,
    ),
  );
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? (error.stack ?? error.message) : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
