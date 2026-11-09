import { createHash } from "crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { PUBLISH_SAFETY_CEILING, getSourceCoverage, publishEligibleRecords } from "./publish";

// Mirrors publish.ts's own (unexported) contentHashFor, so this test can set up a
// pre-existing Review that a staged row should dedupe against by content.
function contentHashFor(productId: string, sourceProvider: string, text: string): string {
  const normalized = text.trim().toLowerCase().replace(/\s+/g, " ");
  return createHash("sha256").update(`${productId}|${sourceProvider}|${normalized}`).digest("hex");
}

// Integration tests against the real seeded database (same convention as
// kaggleAmazon.test.ts and reddit.test.ts). Uses dedicated test-only SourceRule providers
// rather than touching any real source's storageAllowed/displayAllowed flags, so these
// tests can never leave a real, currently-blocked source in a different state than they
// found it. Everything created here is cleaned up in afterAll.

const RUN_ID = Date.now();
const TEST_PRODUCT_SLUG = `test-publish-product-${RUN_ID}`;
const ALLOWED_SOURCE = `test_publish_allowed_${RUN_ID}`;
const STORAGE_BLOCKED_SOURCE = `test_publish_storage_blocked_${RUN_ID}`;
const DISPLAY_BLOCKED_SOURCE = `test_publish_display_blocked_${RUN_ID}`;

function stageRecord(source: string, overrides: Partial<Parameters<typeof prisma.datasetImportRecord.create>[0]["data"]> = {}) {
  return prisma.datasetImportRecord.create({
    data: {
      source,
      datasetId: "test-dataset",
      config: "test-config",
      split: "full",
      rowIndex: 0,
      externalId: `${source}:${RUN_ID}:${Math.random()}`,
      payloadJson: JSON.stringify({ text: "Works great, very happy with it." }),
      ...overrides,
    },
  });
}

beforeAll(async () => {
  await prisma.product.create({
    data: {
      slug: TEST_PRODUCT_SLUG,
      category: "headphones",
      name: "Publish Test Headphones",
      brand: "PublishTestBrand",
      summary: "Throwaway product for publish.ts tests, deleted in afterAll.",
      status: "draft",
    },
  });
  await prisma.sourceRule.createMany({
    data: [
      {
        provider: ALLOWED_SOURCE,
        storageAllowed: true,
        displayAllowed: true,
        retentionNote: "test",
        refreshNote: "test",
        deletionNote: "test",
      },
      {
        provider: STORAGE_BLOCKED_SOURCE,
        storageAllowed: false,
        displayAllowed: true,
        retentionNote: "test",
        refreshNote: "test",
        deletionNote: "test",
      },
      {
        provider: DISPLAY_BLOCKED_SOURCE,
        storageAllowed: true,
        displayAllowed: false,
        retentionNote: "test",
        refreshNote: "test",
        deletionNote: "test",
      },
    ],
  });
});

afterAll(async () => {
  await prisma.review.deleteMany({
    where: { sourceProvider: { in: [ALLOWED_SOURCE, STORAGE_BLOCKED_SOURCE, DISPLAY_BLOCKED_SOURCE] } },
  });
  await prisma.datasetImportRecord.deleteMany({
    where: { source: { in: [ALLOWED_SOURCE, STORAGE_BLOCKED_SOURCE, DISPLAY_BLOCKED_SOURCE] } },
  });
  await prisma.sourceRule.deleteMany({
    where: { provider: { in: [ALLOWED_SOURCE, STORAGE_BLOCKED_SOURCE, DISPLAY_BLOCKED_SOURCE] } },
  });
  await prisma.product.delete({ where: { slug: TEST_PRODUCT_SLUG } }).catch(() => {});
});

describe("publishEligibleRecords: gating", () => {
  it("blocks when no SourceRule exists for the source", async () => {
    const summary = await publishEligibleRecords(`unknown_source_${RUN_ID}`);
    expect(summary.blocked).toBe(true);
    expect(summary.blockedReason).toMatch(/No SourceRule/);
    expect(summary.published).toBe(0);
  });

  it("blocks when storageAllowed is false, even if displayAllowed is true", async () => {
    await stageRecord(STORAGE_BLOCKED_SOURCE, { productSlug: TEST_PRODUCT_SLUG, matchConfidence: 0.9 });
    const summary = await publishEligibleRecords(STORAGE_BLOCKED_SOURCE);
    expect(summary.blocked).toBe(true);
    expect(summary.blockedReason).toMatch(/storageAllowed/);
    expect(summary.published).toBe(0);

    const stillUnpublished = await prisma.datasetImportRecord.count({
      where: { source: STORAGE_BLOCKED_SOURCE, publishedReviewId: null },
    });
    expect(stillUnpublished).toBe(1);
  });

  it("blocks when displayAllowed is false, even if storageAllowed is true", async () => {
    await stageRecord(DISPLAY_BLOCKED_SOURCE, { productSlug: TEST_PRODUCT_SLUG, matchConfidence: 0.9 });
    const summary = await publishEligibleRecords(DISPLAY_BLOCKED_SOURCE);
    expect(summary.blocked).toBe(true);
    expect(summary.blockedReason).toMatch(/displayAllowed/);
    expect(summary.published).toBe(0);
  });

  it("never flips SourceRule flags itself", async () => {
    await publishEligibleRecords(STORAGE_BLOCKED_SOURCE);
    const rule = await prisma.sourceRule.findUnique({ where: { provider: STORAGE_BLOCKED_SOURCE } });
    expect(rule?.storageAllowed).toBe(false);
  });
});

describe("publishEligibleRecords: matching and confidence", () => {
  it("leaves an unmatched row (no productSlug) staged, counted as needsReview", async () => {
    await stageRecord(ALLOWED_SOURCE, { productSlug: null, matchConfidence: null });
    const summary = await publishEligibleRecords(ALLOWED_SOURCE);
    expect(summary.needsReview).toBeGreaterThanOrEqual(1);
  });

  it("leaves a low-confidence match staged instead of auto-publishing it", async () => {
    await stageRecord(ALLOWED_SOURCE, { productSlug: TEST_PRODUCT_SLUG, matchConfidence: 0.3 });
    const summary = await publishEligibleRecords(ALLOWED_SOURCE);
    expect(summary.needsReview).toBeGreaterThanOrEqual(1);
    expect(summary.published).toBe(0);
  });

  it("publishes a row matched above the confidence threshold, writing a real Review", async () => {
    const externalId = `${ALLOWED_SOURCE}:${RUN_ID}:publish-me`;
    await stageRecord(ALLOWED_SOURCE, {
      externalId,
      productSlug: TEST_PRODUCT_SLUG,
      matchConfidence: 0.9,
      payloadJson: JSON.stringify({ text: "Genuinely excellent sound stage.", rating: 5, ratingScale: 5 }),
    });

    const summary = await publishEligibleRecords(ALLOWED_SOURCE);
    expect(summary.published).toBe(1);
    expect(summary.pathsToRevalidate).toContain(`/products/${TEST_PRODUCT_SLUG}`);

    const review = await prisma.review.findUnique({
      where: { sourceProvider_externalReviewId: { sourceProvider: ALLOWED_SOURCE, externalReviewId: externalId } },
    });
    expect(review).not.toBeNull();
    expect(review?.text).toBe("Genuinely excellent sound stage.");
    expect(review?.rating).toBe(5);

    const record = await prisma.datasetImportRecord.findUnique({ where: { externalId } });
    expect(record?.publishedReviewId).toBe(review?.id);
  });
});

describe("publishEligibleRecords: idempotency", () => {
  it("does not reconsider an already-published row on a second run", async () => {
    const externalId = `${ALLOWED_SOURCE}:${RUN_ID}:idempotent`;
    await stageRecord(ALLOWED_SOURCE, {
      externalId,
      productSlug: TEST_PRODUCT_SLUG,
      matchConfidence: 0.9,
      payloadJson: JSON.stringify({ text: "Idempotency check review text." }),
    });

    const first = await publishEligibleRecords(ALLOWED_SOURCE, { limit: 1000 });
    expect(first.published).toBeGreaterThanOrEqual(1);

    const reviewCountAfterFirst = await prisma.review.count({ where: { sourceProvider: ALLOWED_SOURCE } });
    const second = await publishEligibleRecords(ALLOWED_SOURCE, { limit: 1000 });
    const reviewCountAfterSecond = await prisma.review.count({ where: { sourceProvider: ALLOWED_SOURCE } });

    expect(reviewCountAfterSecond).toBe(reviewCountAfterFirst);
    expect(second.published).toBe(0);
  });

  it("links to an existing Review by content hash instead of duplicating it", async () => {
    const text = "Pre-existing review content for dedup check.";
    const product = await prisma.product.findUniqueOrThrow({ where: { slug: TEST_PRODUCT_SLUG } });
    const existingReview = await prisma.review.create({
      data: {
        productId: product.id,
        sourceProvider: ALLOWED_SOURCE,
        sourceType: "marketplace",
        sourceName: ALLOWED_SOURCE,
        text,
        reviewerContextTagsJson: "[]",
        contentHash: contentHashFor(product.id, ALLOWED_SOURCE, text),
      },
    });

    await stageRecord(ALLOWED_SOURCE, {
      productSlug: TEST_PRODUCT_SLUG,
      matchConfidence: 0.9,
      payloadJson: JSON.stringify({ text }),
    });

    const summary = await publishEligibleRecords(ALLOWED_SOURCE, { limit: 1000 });
    expect(summary.alreadyPublished).toBeGreaterThanOrEqual(1);

    const reviewsWithThisText = await prisma.review.count({
      where: { sourceProvider: ALLOWED_SOURCE, text },
    });
    expect(reviewsWithThisText).toBe(1);

    await prisma.review.delete({ where: { id: existingReview.id } }).catch(() => {});
  });
});

describe("publishEligibleRecords: safety ceiling", () => {
  it("refuses a requested limit over the safety ceiling without confirmLargeImport", async () => {
    await expect(publishEligibleRecords(ALLOWED_SOURCE, { limit: PUBLISH_SAFETY_CEILING + 1 })).rejects.toThrow(
      /safety ceiling/,
    );
  });

  it("allows it once confirmLargeImport is set", async () => {
    const summary = await publishEligibleRecords(ALLOWED_SOURCE, {
      limit: PUBLISH_SAFETY_CEILING + 1,
      confirmLargeImport: true,
    });
    expect(summary.blocked).toBe(false);
  });
});

describe("getSourceCoverage", () => {
  it("reports accurate staged/published/needsReview counts queried from the database", async () => {
    const coverage = await getSourceCoverage(ALLOWED_SOURCE);
    const staged = await prisma.datasetImportRecord.count({ where: { source: ALLOWED_SOURCE } });
    const published = await prisma.datasetImportRecord.count({
      where: { source: ALLOWED_SOURCE, publishedReviewId: { not: null } },
    });
    expect(coverage.staged).toBe(staged);
    expect(coverage.published).toBe(published);
    expect(coverage.needsReview).toBe(staged - published);
    expect(coverage.storageAllowed).toBe(true);
    expect(coverage.displayAllowed).toBe(true);
  });

  it("reports storageAllowed/displayAllowed false for a source with no SourceRule", async () => {
    const coverage = await getSourceCoverage(`unknown_source_${RUN_ID}`);
    expect(coverage.storageAllowed).toBe(false);
    expect(coverage.displayAllowed).toBe(false);
    expect(coverage.staged).toBe(0);
  });
});
