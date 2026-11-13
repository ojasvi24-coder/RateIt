import { describe, expect, it } from "vitest";
import { computeReviewQualityScore, MAX_QUALITY_SCORE, MIN_QUALITY_SCORE } from "./reviewQuality";

function baseInput(overrides: Partial<Parameters<typeof computeReviewQualityScore>[0]> = {}) {
  return {
    text: "",
    attributeMentionCount: 0,
    verifiedPurchase: null,
    helpfulVotes: null,
    siblingNormalizedTexts: [] as string[],
    ...overrides,
  };
}

describe("computeReviewQualityScore", () => {
  it("scores a detailed, relevant review above neutral", () => {
    const score = computeReviewQualityScore(
      baseInput({
        text:
          "The battery lasted about 30 hours of continuous playback for me, which is longer " +
          "than advertised, and the noise cancelling held up even on a loud 6 hour flight.",
        attributeMentionCount: 2,
      }),
    );
    expect(score).toBeGreaterThan(1);
  });

  it("scores a very short review at or below neutral", () => {
    const score = computeReviewQualityScore(baseInput({ text: "Good." }));
    expect(score).toBeLessThan(1);
  });

  it("penalizes generic boilerplate praise", () => {
    const generic = computeReviewQualityScore(baseInput({ text: "Great product, fast shipping!" }));
    const specific = computeReviewQualityScore(
      baseInput({
        text: "Great product, fast shipping, but the strap snapped after two weeks of daily wear.",
      }),
    );
    expect(generic).toBeLessThan(specific);
  });

  it("penalizes a near-duplicate of an earlier review in the same run", () => {
    const text = "This spray smells nice and lasts most of the day without reapplying.";
    const siblingNormalizedTexts = [text.trim().toLowerCase()];
    const dup = computeReviewQualityScore(baseInput({ text, siblingNormalizedTexts }));
    const unique = computeReviewQualityScore(baseInput({ text, siblingNormalizedTexts: [] }));
    expect(dup).toBeLessThan(unique);
  });

  it("treats verifiedPurchase as a secondary bonus, not a primary driver", () => {
    const withoutBonus = computeReviewQualityScore(
      baseInput({ text: "Fits true to size and the fabric feels durable after a month.", verifiedPurchase: null }),
    );
    const withBonus = computeReviewQualityScore(
      baseInput({ text: "Fits true to size and the fabric feels durable after a month.", verifiedPurchase: true }),
    );
    expect(withBonus).toBeGreaterThan(withoutBonus);
    expect(withBonus / withoutBonus).toBeLessThan(1.2);
  });

  it("treats helpfulVotes as a bounded, log-scaled bonus", () => {
    const fewVotes = computeReviewQualityScore(
      baseInput({ text: "Runs small, order one size up for a true fit.", helpfulVotes: 2 }),
    );
    const manyVotes = computeReviewQualityScore(
      baseInput({ text: "Runs small, order one size up for a true fit.", helpfulVotes: 500 }),
    );
    expect(manyVotes).toBeGreaterThan(fewVotes);
  });

  it("never returns a value outside the documented bounds", () => {
    const low = computeReviewQualityScore(baseInput({ text: "ok" }));
    const high = computeReviewQualityScore(
      baseInput({
        text: "x".repeat(2000) + " 30 hours 100 cycles",
        attributeMentionCount: 20,
        verifiedPurchase: true,
        helpfulVotes: 100000,
      }),
    );
    expect(low).toBeGreaterThanOrEqual(MIN_QUALITY_SCORE);
    expect(high).toBeLessThanOrEqual(MAX_QUALITY_SCORE);
  });
});
