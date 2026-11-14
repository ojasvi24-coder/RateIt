import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { computeAggregateRating } from "@/lib/ratings";
import { aggregateRatingsBySlug } from "./ratingsBulk";

// The SQL aggregation must give exactly what lib/ratings.ts's computeAggregateRating gives for
// the same reviews. Integration test against the real database; its throwaway rows are deleted
// in afterAll.

const RUN_ID = Date.now();
const SLUG_MIXED = `test-ratings-mixed-${RUN_ID}`;
const SLUG_UNRATED = `test-ratings-unrated-${RUN_ID}`;
const SLUG_EMPTY = `test-ratings-empty-${RUN_ID}`;

const mixed = [
  { rating: 5, ratingScale: 5 },
  { rating: 9, ratingScale: 10 },
  { rating: 3, ratingScale: 5 },
  { rating: 4.5, ratingScale: 5 },
  { rating: null, ratingScale: null },
  { rating: 4, ratingScale: null },
  { rating: 4, ratingScale: 0 },
];
const unrated = [
  { rating: null, ratingScale: 5 },
  { rating: null, ratingScale: null },
];

async function makeProduct(slug: string, reviews: { rating: number | null; ratingScale: number | null }[]) {
  const product = await prisma.product.create({
    data: { slug, category: "electronics", name: slug, brand: "RatingsTest", summary: "Throwaway product for ratings tests." },
  });
  for (const [i, r] of reviews.entries()) {
    await prisma.review.create({
      data: {
        productId: product.id,
        sourceProvider: `test_ratings_${RUN_ID}`,
        sourceName: "Test",
        text: `ratings test review ${slug} ${i}`,
        contentHash: `${slug}-${i}`,
        rating: r.rating,
        ratingScale: r.ratingScale,
      },
    });
  }
}

beforeAll(async () => {
  await makeProduct(SLUG_MIXED, mixed);
  await makeProduct(SLUG_UNRATED, unrated);
  await makeProduct(SLUG_EMPTY, []);
});

afterAll(async () => {
  await prisma.product.deleteMany({ where: { slug: { startsWith: "test-ratings-" } } });
});

describe("aggregateRatingsBySlug", () => {
  it("matches computeAggregateRating for mixed scales and unrated reviews", async () => {
    const result = await aggregateRatingsBySlug([SLUG_MIXED, SLUG_UNRATED, SLUG_EMPTY]);
    expect(result.get(SLUG_MIXED)).toEqual(computeAggregateRating(mixed));
    expect(result.get(SLUG_UNRATED)).toEqual(computeAggregateRating(unrated));
    expect(result.get(SLUG_EMPTY)).toEqual(computeAggregateRating([]));
  });

  it("has the expected values for the mixed case", async () => {
    const result = await aggregateRatingsBySlug([SLUG_MIXED]);
    // (5 + 4.5 + 3 + 4.5) / 4 = 4.25, rounded to one decimal; 4 rated, 7 total.
    expect(result.get(SLUG_MIXED)).toEqual({ average: 4.3, sampleSize: 4, totalReviews: 7 });
  });

  it("returns an entry for every requested product and skips unknown slugs", async () => {
    const result = await aggregateRatingsBySlug([SLUG_EMPTY, "no-such-slug-xyz"]);
    expect([...result.keys()]).toEqual([SLUG_EMPTY]);
  });
});
