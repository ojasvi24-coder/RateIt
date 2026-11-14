import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { measureQueries } from "@/lib/dbStats";
import { customerFacingWhere } from "@/lib/matching/eligibility";
import {
  createCommunityReview,
  deleteCommunityReview,
  listCommunityReviews,
  moderateCommunityReview,
  updateCommunityReview,
} from "@/lib/community/service";
import { COMMUNITY_SOURCE_NAME } from "@/lib/community/validation";

// Integration test against the real database, on throwaway rows deleted in afterAll. It is also
// the place where the Neon cost of each write is pinned: statements are counted per operation.

const RUN_ID = Date.now();
const SLUG = `test-community-${RUN_ID}`;
const SHORT_SLUG = `test-community-short-${RUN_ID}`;
const KEY = (n: string) => `test-author-${n}-${RUN_ID}`;

const IMPORTED = [
  "The battery lasts about 9 hours of video playback and charges fully in under two hours.",
  "My left earcup cracked after three months of daily use in a gym bag, otherwise the fit is fine.",
  "Connecting over bluetooth took ten seconds and the signal stayed stable across my whole apartment.",
  "The screen is bright enough outdoors but the speaker volume tops out lower than my old model.",
  "After two weeks of commuting the cushion still feels comfortable and the noise cancelling works.",
];
const SUBSTANTIVE_A = "I used it daily for a month: the battery lasted about two days of normal use and the screen stayed bright outside.";
const SUBSTANTIVE_A2 = "Update after three months: the battery now lasts about a day and a half, and the hinge feels sturdy.";
const SUBSTANTIVE_B = "After six weeks of travel the case still looks new, and the cable is long enough to reach the bedside outlet.";
const GENERIC_C = "Really great product, would buy it again for sure.";

async function makeProduct(slug: string, reviewCount: number): Promise<string> {
  const product = await prisma.product.create({
    data: {
      slug,
      category: "electronics",
      name: `Community Test ${slug}`,
      brand: "CommunityTest",
      summary: "Throwaway product for community review tests.",
      status: "published",
      dataOrigin: "real_import",
      availabilityCountry: "US",
      priceCurrency: "USD",
      priceAmountCents: 2500,
      qualifyingReviewCount: reviewCount,
      images: { create: [{ url: `https://m.media-amazon.com/images/I/${slug}.jpg`, kind: "official" }] },
    },
  });
  for (const [i, text] of IMPORTED.slice(0, reviewCount).entries()) {
    await prisma.review.create({
      data: { productId: product.id, sourceProvider: `test_community_${RUN_ID}`, sourceName: "Test", text: `${text} (${slug})`, contentHash: `${slug}-${i}`, rating: 4, ratingScale: 5 },
    });
  }
  return product.id;
}

const product = () => prisma.product.findUniqueOrThrow({ where: { slug: SLUG }, select: { id: true, qualifyingReviewCount: true, reviewVersion: true } });

beforeAll(async () => {
  await makeProduct(SLUG, 5);
  await makeProduct(SHORT_SLUG, 4);
});

afterAll(async () => {
  await prisma.review.deleteMany({ where: { product: { slug: { startsWith: "test-community-" } } } });
  await prisma.product.deleteMany({ where: { slug: { startsWith: "test-community-" } } });
});

describe("community review lifecycle", () => {
  it("is visible to the shared eligibility gate at exactly the threshold", async () => {
    expect(await prisma.product.count({ where: { slug: SLUG, ...customerFacingWhere() } })).toBe(1);
  });

  it("creates a labelled review, recounts, bumps the review version, in a bounded number of statements", async () => {
    const before = await product();
    const { result, statements } = await measureQueries(() => createCommunityReview(SLUG, KEY("a"), { rating: 4, text: SUBSTANTIVE_A }));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.sourceName).toBe(COMMUNITY_SOURCE_NAME);
      expect(result.value.mine).toBe(true);
      expect(result.value.countsTowardComparisons).toBe(true);
    }
    const after = await product();
    expect(after.qualifyingReviewCount).toBe(before.qualifyingReviewCount + 1);
    expect(after.reviewVersion).toBe(before.reviewVersion + 1);
    const row = await prisma.review.findFirstOrThrow({ where: { productId: before.id, sourceProvider: "rateit_community" } });
    expect(row.sourceType).toBe("community");
    expect(row.status).toBe("published");
    expect(statements).toBeLessThanOrEqual(10);
  });

  it("stores a signed-in author's name and account only when given, and defaults to anonymous", async () => {
    const named = await createCommunityReview(SLUG, KEY("named"), { rating: 5, text: SUBSTANTIVE_B }, { userId: "user-test-1", authorName: "Sam" });
    expect(named.ok && named.value.authorName).toBe("Sam");
    const namedRow = await prisma.review.findFirstOrThrow({ where: { authorKey: KEY("named") } });
    expect(namedRow).toMatchObject({ userId: "user-test-1", authorName: "Sam" });
    const plain = await prisma.review.findFirstOrThrow({ where: { productId: namedRow.productId, authorKey: KEY("a") } });
    expect(plain).toMatchObject({ userId: null, authorName: null });
    expect(await deleteCommunityReview(SLUG, KEY("named"))).toMatchObject({ ok: true });
  });

  it("refuses a second review from the same author, without writing", async () => {
    const before = await product();
    const { result, statements } = await measureQueries(() => createCommunityReview(SLUG, KEY("a"), { rating: 5, text: SUBSTANTIVE_A2 }));
    expect(result).toMatchObject({ ok: false, error: "already_reviewed" });
    expect((await product()).reviewVersion).toBe(before.reviewVersion);
    expect(statements).toBeLessThanOrEqual(3);
  });

  it("lets only one of two simultaneous submits from one author succeed (unique constraint)", async () => {
    const [x, y] = await Promise.all([
      createCommunityReview(SLUG, KEY("b"), { rating: 5, text: SUBSTANTIVE_B }),
      createCommunityReview(SLUG, KEY("b"), { rating: 5, text: SUBSTANTIVE_B }),
    ]);
    expect([x.ok, y.ok].filter(Boolean)).toHaveLength(1);
    const failed = x.ok ? y : x;
    expect(failed).toMatchObject({ ok: false, error: "already_reviewed" });
    const rows = await prisma.review.count({ where: { productId: (await product()).id, authorKey: { not: null } } });
    expect(rows).toBe(2); // author a and author b, once each
  });

  it("publishes a generic review but does not let it raise the qualifying count", async () => {
    const before = await product();
    const { result } = await measureQueries(() => createCommunityReview(SLUG, KEY("c"), { rating: 5, text: GENERIC_C }));
    expect(result.ok && result.value.countsTowardComparisons).toBe(false);
    expect((await product()).qualifyingReviewCount).toBe(before.qualifyingReviewCount);
  });

  it("validates on the server", async () => {
    expect((await createCommunityReview(SLUG, KEY("d"), { rating: 9, text: SUBSTANTIVE_A })).ok).toBe(false);
    expect((await createCommunityReview(SLUG, KEY("d"), { rating: 3, text: "short" })).ok).toBe(false);
  });

  it("does not accept a review for a product that is not eligible", async () => {
    expect(await createCommunityReview(SHORT_SLUG, KEY("e"), { rating: 4, text: SUBSTANTIVE_A })).toMatchObject({ ok: false, error: "not_found" });
    expect(await createCommunityReview("no-such-product", KEY("e"), { rating: 4, text: SUBSTANTIVE_A })).toMatchObject({ ok: false, error: "not_found" });
  });

  it("lets the author edit their own review, and nobody else", async () => {
    const before = await product();
    const { result, statements } = await measureQueries(() => updateCommunityReview(SLUG, KEY("a"), { rating: 5, text: SUBSTANTIVE_A2 }));
    expect(result.ok && result.value.text).toBe(SUBSTANTIVE_A2);
    expect(result.ok && result.value.editedAt).not.toBeNull();
    expect((await product()).reviewVersion).toBe(before.reviewVersion + 1);
    expect(statements).toBeLessThanOrEqual(10);
    expect(await updateCommunityReview(SLUG, KEY("stranger"), { rating: 1, text: SUBSTANTIVE_A })).toMatchObject({ ok: false, error: "no_review" });
  });

  it("pages community reviews and marks the caller's own", async () => {
    const id = (await product()).id;
    const first = await listCommunityReviews(id, KEY("a"), 0, 2);
    expect(first.reviews).toHaveLength(2);
    expect(first.hasMore).toBe(true);
    const second = await listCommunityReviews(id, KEY("a"), 1, 2);
    expect(second.reviews).toHaveLength(1);
    expect(second.hasMore).toBe(false);
    expect([...first.reviews, ...second.reviews].filter((r) => r.mine)).toHaveLength(1);
  });

  it("hides a review from every read path when a moderator hides it, and restores it", async () => {
    const id = (await product()).id;
    const target = await prisma.review.findFirstOrThrow({ where: { productId: id, authorKey: KEY("a") }, select: { id: true } });
    const before = await product();
    expect(await moderateCommunityReview(target.id, "hide")).toMatchObject({ ok: true, value: { status: "hidden" } });
    const hidden = await listCommunityReviews(id, KEY("a"), 0, 10);
    expect(hidden.reviews.some((r) => r.mine)).toBe(false);
    expect((await product()).reviewVersion).toBe(before.reviewVersion + 1);
    expect(await moderateCommunityReview(target.id, "unhide")).toMatchObject({ ok: true, value: { status: "published" } });
    expect((await listCommunityReviews(id, KEY("a"), 0, 10)).reviews.some((r) => r.mine)).toBe(true);
  });

  it("lets the author delete their own review, recounts, and a second delete finds nothing", async () => {
    const before = await product();
    const { result, statements } = await measureQueries(() => deleteCommunityReview(SLUG, KEY("a")));
    expect(result.ok).toBe(true);
    const after = await product();
    expect(after.reviewVersion).toBe(before.reviewVersion + 1);
    expect(after.qualifyingReviewCount).toBe(before.qualifyingReviewCount - 1);
    expect(statements).toBeLessThanOrEqual(8);
    expect(await deleteCommunityReview(SLUG, KEY("a"))).toMatchObject({ ok: false, error: "no_review" });
  });
});
