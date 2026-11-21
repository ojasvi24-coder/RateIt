import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("ai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("ai")>();
  return { ...actual, generateText: vi.fn() };
});

import { generateText } from "ai";
import { prisma } from "@/lib/db";
import { refreshProductEligibility } from "@/lib/catalog/refreshEligibility";
import { checkComparisonAvailability } from "@/lib/catalog/comparison";
import { buildComparisonEvidence, generateCompareRecommendation } from "@/lib/assistant/compareRecommendation";
import { getMinQualifyingReviews } from "@/lib/catalog/config";

// Integration test against the real database (same convention as eligibility.test.ts), with
// the model call mocked so it is free, instant and can be made to fail on demand. Three
// throwaway products: two with exactly the minimum number of qualifying reviews, one with
// one fewer. Deleted in afterAll.

const RUN_ID = Date.now();
const PROVIDER = `test_compare_${RUN_ID}`;
const MIN = getMinQualifyingReviews();
const slug = (n: string) => `test-compare-${n}-${RUN_ID}`;

const TEXTS = [
  "The battery lasts about 9 hours of video playback and charges fully in under two hours.",
  "My left earcup cracked after three months of daily use in a gym bag, otherwise the fit is fine.",
  "Connecting over bluetooth took ten seconds and the signal stayed stable across my whole apartment.",
  "The screen is bright enough outdoors but the speaker volume tops out lower than my old model.",
  "After two weeks of commuting the cushion still feels comfortable and the noise cancelling works.",
  "Setup took five minutes, the cable is long enough, and the microphone sounds clear on calls.",
];

const ids: Record<string, string> = {};

/** observedAt is when the price was last checked; a fresh one (the default) shows, an old one does not. */
async function makeProduct(name: string, reviewCount: number, priceCents: number, observedAt: Date = new Date()): Promise<void> {
  const product = await prisma.product.create({
    data: {
      slug: slug(name),
      category: "electronics",
      name: `Compare Test ${name}`,
      brand: "CompareTestBrand",
      summary: "Throwaway product for comparison tests.",
      status: "published",
      dataOrigin: "real_import",
      availabilityCountry: "US",
      priceCurrency: "USD",
      priceAmountCents: priceCents,
      priceText: "Listed price as of 2023 (Amazon Reviews 2023 dataset snapshot)",
      priceObservedAt: observedAt,
      specsJson: JSON.stringify({ "Item model number": `T-${name}` }),
      images: { create: [{ url: `https://m.media-amazon.com/images/I/test-${name}-${RUN_ID}.jpg`, kind: "official" }] },
    },
  });
  ids[name] = product.id;
  for (const [i, text] of TEXTS.slice(0, reviewCount).entries()) {
    await prisma.review.create({
      data: {
        productId: product.id,
        sourceProvider: PROVIDER,
        sourceName: "Test",
        text: `${text} (${name})`,
        contentHash: `${PROVIDER}-${name}-${i}`,
        externalReviewId: `${PROVIDER}:${name}:${i}`,
        rating: i === 1 ? 2 : 4,
        ratingScale: 5,
        verifiedPurchase: true,
      },
    });
  }
  await refreshProductEligibility({ productIds: [product.id] });
}

beforeAll(async () => {
  await makeProduct("five-a", MIN, 1999);
  await makeProduct("five-b", MIN, 2999);
  await makeProduct("four", MIN - 1, 1499);
  await makeProduct("stale", MIN, 2499, new Date("2023-09-01"));
});

afterAll(async () => {
  await prisma.review.deleteMany({ where: { sourceProvider: PROVIDER } });
  await prisma.product.deleteMany({ where: { slug: { startsWith: "test-compare-" } } });
});

beforeEach(() => {
  process.env.GROQ_API_KEY = "test-key";
  vi.mocked(generateText).mockReset();
});

async function reviewIdsOf(name: string): Promise<string[]> {
  return (await prisma.review.findMany({ where: { productId: ids[name] }, select: { id: true } })).map((r) => r.id);
}

describe("comparison availability", () => {
  it("allows products that have exactly the required number of distinct substantive reviews", async () => {
    const [a, b] = await checkComparisonAvailability([slug("five-a"), slug("five-b")]);
    expect(a.comparable).toBe(true);
    expect(b.comparable).toBe(true);
    expect(a.distinctSubstantiveReviews).toBe(MIN);
  });

  it("blocks a product one review short, names it, and says why", async () => {
    const [item] = await checkComparisonAvailability([slug("four")]);
    expect(item.comparable).toBe(false);
    expect(item.name).toBe("Compare Test four");
    expect(item.block).toBe("too_few_reviews");
    expect(item.message).toMatch(/enough detailed reviews/);
  });

  it("reports an id that no longer exists", async () => {
    const [item] = await checkComparisonAvailability(["no-such-product-xyz"]);
    expect(item.comparable).toBe(false);
    expect(item.block).toBe("not_found");
  });
});

describe("comparison evidence and stale prices", () => {
  it("tells the model a price older than 30 days is unavailable, with when it was last checked, never the old number", async () => {
    const evidence = await buildComparisonEvidence([slug("five-a"), slug("stale")], ["performance", "battery", "display"]);
    expect(evidence.evidenceText).toContain("$19.99");
    expect(evidence.evidenceText).toContain("Price unavailable");
    expect(evidence.evidenceText).toContain("Last checked Sep 2023");
    expect(evidence.evidenceText).not.toContain("$24.99");
  });
});

describe("comparison evidence", () => {
  it("gives every qualifying product catalog facts and excerpts, even with no priority keyword matches", async () => {
    const evidence = await buildComparisonEvidence([slug("five-a"), slug("five-b")], ["performance", "battery", "display"]);
    const text = evidence.evidenceText;
    expect(text).toContain("$19.99");
    expect(text).toContain("$29.99");
    const thisMonth = new Date().toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
    expect(text).toContain(`Listed price (${thisMonth})`);
    expect(text).toContain("Item model number: T-five-a");
    expect(evidence.shownReviewIds.get(slug("five-a"))?.length).toBeGreaterThan(0);
    expect(evidence.shownReviewIds.get(slug("five-b"))?.length).toBeGreaterThan(0);
    expect(text).not.toContain("(no reviews specific to these priorities)");
  });
});

describe("generateCompareRecommendation", () => {
  it("returns a recommendation grounded in shown reviews", async () => {
    const aIds = await reviewIdsOf("five-a");
    const bIds = await reviewIdsOf("five-b");
    vi.mocked(generateText).mockResolvedValue({
      output: {
        bestMatch: { productId: slug("five-a"), line: "Reviewers say the battery lasts about 9 hours.", supportingReviewIds: [aIds[0]] },
        alternative: { productId: slug("five-b"), line: "One reviewer found the setup took five minutes.", supportingReviewIds: [bIds[0]] },
        whenItDepends: null,
        evidenceGaps: [],
        evidenceLimited: false,
      },
    } as never);
    const outcome = await generateCompareRecommendation([slug("five-a"), slug("five-b")], ["battery", "display"]);
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.result.bestMatch?.product.id).toBe(slug("five-a"));
      expect(outcome.result.alternative?.product.id).toBe(slug("five-b"));
    }
  });

  it("still returns the answer when the model cites no valid review ids, using the excerpts it was shown", async () => {
    vi.mocked(generateText).mockResolvedValue({
      output: {
        bestMatch: { productId: slug("five-a"), line: "Reviewers say the battery lasts about 9 hours.", supportingReviewIds: ["made-up-id"] },
        alternative: null,
        whenItDepends: null,
        evidenceGaps: [],
        evidenceLimited: false,
      },
    } as never);
    const outcome = await generateCompareRecommendation([slug("five-a"), slug("five-b")], ["battery"]);
    expect(outcome.ok && outcome.result.bestMatch?.supportingReviews.length).toBeGreaterThan(0);
  });

  it("reports a failed model call as llm_failed instead of throwing", async () => {
    vi.mocked(generateText).mockRejectedValue(new Error("network down"));
    const outcome = await generateCompareRecommendation([slug("five-a"), slug("five-b")], ["battery"]);
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.failure.code).toBe("llm_failed");
  });

  it("reports a rate limit wrapped in a retry error as busy", async () => {
    const { APICallError, RetryError } = await import("ai");
    const apiError = new APICallError({ message: "rate limit", url: "x", requestBodyValues: {}, statusCode: 429 });
    vi.mocked(generateText).mockRejectedValue(
      new RetryError({ message: "Failed after 3 attempts", reason: "maxRetriesExceeded", errors: [apiError] }),
    );
    const outcome = await generateCompareRecommendation([slug("five-a"), slug("five-b")], ["battery"]);
    expect(outcome.ok).toBe(false);
    if (!outcome.ok && outcome.failure.code === "llm_failed") expect(outcome.failure.busy).toBe(true);
    else throw new Error("expected llm_failed");
  });

  it("refuses a comparison that includes a product with too few reviews, without calling the model", async () => {
    const outcome = await generateCompareRecommendation([slug("five-a"), slug("four")], ["battery"]);
    expect(outcome.ok).toBe(false);
    if (!outcome.ok && outcome.failure.code === "unavailable") {
      expect(outcome.failure.items.map((i) => i.id)).toEqual([slug("four")]);
    } else {
      throw new Error("expected an unavailable failure");
    }
    expect(vi.mocked(generateText)).not.toHaveBeenCalled();
  });

  it("accepts a product id the model wrapped in brackets or cut short, but not an ambiguous one", async () => {
    vi.mocked(generateText).mockResolvedValue({
      output: {
        bestMatch: { productId: `[${slug("five-a")}]`, line: "Reviewers say the battery lasts about 9 hours.", supportingReviewIds: [] },
        alternative: { productId: slug("five-b").slice(0, -3), line: "One reviewer found the setup took five minutes.", supportingReviewIds: [] },
        whenItDepends: null,
        evidenceGaps: [],
        evidenceLimited: false,
      },
    } as never);
    const outcome = await generateCompareRecommendation([slug("five-a"), slug("five-b")], ["battery"]);
    expect(outcome.ok && outcome.result.bestMatch?.product.id).toBe(slug("five-a"));
    expect(outcome.ok && outcome.result.alternative?.product.id).toBe(slug("five-b"));
  });

  it("reports not_configured when there is no API key", async () => {
    delete process.env.GROQ_API_KEY;
    const outcome = await generateCompareRecommendation([slug("five-a"), slug("five-b")], ["battery"]);
    expect(outcome).toEqual({ ok: false, failure: { code: "not_configured" } });
  });
});
