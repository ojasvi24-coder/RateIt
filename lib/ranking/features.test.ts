import { describe, expect, it } from "vitest";
import { extractFeatures, featuresToVector, FEATURE_ORDER } from "./features";
import type { AggregateRating, Insight, Product, Review } from "@/lib/types";

function makeProduct(overrides: Partial<Product> = {}): Product {
  return {
    id: "p1",
    name: "Test Product",
    brand: "Test Brand",
    priceText: null,
    summary: "A test product",
    category: "headphones",
    subcategory: null,
    status: "published",
    specs: null,
    images: [],
    dataOrigin: "real_import",
    availabilityCountry: "US",
    priceCurrency: "USD",
    priceAmountCents: 2000,
    priceObservedAt: null,
    retailerRatingAverage: null,
    retailerRatingCount: null,
    retailerRatingSource: null,
    retailerRatingObservedAt: null,
    ...overrides,
  };
}

function makeInsight(score: number): Insight {
  return {
    productId: "p1",
    priorities: ["comfort"],
    overallFitLabel: "good_fit",
    overallSummary: "1 good fit, 0 trade-offs for your priorities.",
    goodFit: [],
    tradeOffs: [],
    conflicts: [],
    notStated: [],
    matchReasons: [],
    score,
  };
}

function makeReview(overrides: Partial<Review> = {}): Review {
  return {
    id: "r1",
    productId: "p1",
    text: "Great comfort",
    rating: 5,
    ratingScale: 5,
    sourceType: "marketplace",
    sourceName: "Amazon",
    disclosure: "none_stated",
    reviewerContextTags: [],
    attributeMentions: [],
    publishedAt: null,
    media: [],
    verifiedPurchase: null,
    helpfulVotes: null,
    qualityScore: null,
    ...overrides,
  };
}

const RATING: AggregateRating = { average: 4.2, sampleSize: 10, totalReviews: 10 };

describe("extractFeatures", () => {
  it("passes the rule-based score and rating through directly", () => {
    const features = extractFeatures(makeProduct(), makeInsight(3.5), RATING, [makeReview()], null);
    expect(features.priorityMatchScore).toBe(3.5);
    expect(features.ratingAverage).toBe(4.2);
  });

  it("treats a missing rating average as 0, not a guess", () => {
    const features = extractFeatures(
      makeProduct(),
      makeInsight(0),
      { average: null, sampleSize: 0, totalReviews: 0 },
      [],
      null,
    );
    expect(features.ratingAverage).toBe(0);
  });

  it("averages real qualityScores, defaulting a null one to the neutral 1", () => {
    const reviews = [makeReview({ qualityScore: 1.5 }), makeReview({ qualityScore: null }), makeReview({ qualityScore: 0.5 })];
    const features = extractFeatures(makeProduct(), makeInsight(1), RATING, reviews, null);
    expect(features.meanQualityScore).toBeCloseTo(1, 5); // (1.5 + 1 + 0.5) / 3
  });

  it("defaults meanQualityScore to the neutral 1 with no reviews at all", () => {
    const features = extractFeatures(makeProduct(), makeInsight(1), RATING, [], null);
    expect(features.meanQualityScore).toBe(1);
  });

  it("scores priceFit as 1 when no budget is stated", () => {
    const features = extractFeatures(makeProduct({ priceAmountCents: 9999 }), makeInsight(1), RATING, [], null);
    expect(features.priceFitScore).toBe(1);
  });

  it("scores priceFit as 0.5 when price is unknown, distinct from in/out of budget", () => {
    const features = extractFeatures(makeProduct({ priceAmountCents: null }), makeInsight(1), RATING, [], 5000);
    expect(features.priceFitScore).toBe(0.5);
  });

  it("scores priceFit as 1 when in budget and 0 when over budget", () => {
    const inBudget = extractFeatures(makeProduct({ priceAmountCents: 2000 }), makeInsight(1), RATING, [], 5000);
    const overBudget = extractFeatures(makeProduct({ priceAmountCents: 9000 }), makeInsight(1), RATING, [], 5000);
    expect(inBudget.priceFitScore).toBe(1);
    expect(overBudget.priceFitScore).toBe(0);
  });

  it("log-scales review count confidence, never negative, and reads 0 for zero reviews", () => {
    const zero = extractFeatures(makeProduct(), makeInsight(1), { average: null, sampleSize: 0, totalReviews: 0 }, [], null);
    const many = extractFeatures(makeProduct(), makeInsight(1), { average: 4, sampleSize: 999, totalReviews: 999 }, [], null);
    expect(zero.reviewCountConfidence).toBe(0);
    expect(many.reviewCountConfidence).toBeGreaterThan(zero.reviewCountConfidence);
  });
});

describe("featuresToVector", () => {
  it("returns values in FEATURE_ORDER", () => {
    const features = extractFeatures(makeProduct(), makeInsight(2), RATING, [makeReview()], null);
    const vector = featuresToVector(features);
    expect(vector).toHaveLength(FEATURE_ORDER.length);
    expect(vector[FEATURE_ORDER.indexOf("priorityMatchScore")]).toBe(2);
  });
});
