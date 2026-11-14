import { describe, expect, it } from "vitest";
import { MAX_REVIEW_CHARS, MIN_REVIEW_CHARS, cleanReviewText, communityCue, validateCommunityReview } from "./validation";
import { SlidingWindowLimiter } from "./rateLimit";

describe("validateCommunityReview", () => {
  const good = "I used these for two weeks of daily commuting and the battery still lasted about eight hours a day.";

  it("accepts a rating from 1 to 5 with written feedback", () => {
    const result = validateCommunityReview({ rating: 4, text: good });
    expect(result).toMatchObject({ ok: true, rating: 4, text: good, countsTowardComparisons: true });
  });

  it.each([0, 6, 3.5, "4", null, undefined, NaN])("rejects the rating %s", (rating) => {
    const result = validateCommunityReview({ rating, text: good });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.field).toBe("rating");
  });

  it("requires written feedback of a minimum length and caps the maximum", () => {
    expect(validateCommunityReview({ rating: 5, text: "too short" }).ok).toBe(false);
    expect(validateCommunityReview({ rating: 5, text: "x".repeat(MIN_REVIEW_CHARS - 1) }).ok).toBe(false);
    expect(validateCommunityReview({ rating: 5, text: "y".repeat(MAX_REVIEW_CHARS + 1) }).ok).toBe(false);
    expect(validateCommunityReview({ rating: 5 }).ok).toBe(false);
    expect(validateCommunityReview({ rating: 5, text: 42 }).ok).toBe(false);
  });

  it("rejects promotion and contact details", () => {
    const result = validateCommunityReview({ rating: 5, text: "Great stuff, email me at deals@example.com for a discount on bulk orders today." });
    expect(result.ok).toBe(false);
  });

  it("publishes a short generic review but says it will not count toward comparisons", () => {
    const result = validateCommunityReview({ rating: 5, text: "Really great product, would buy it again for sure." });
    expect(result).toMatchObject({ ok: true, countsTowardComparisons: false });
  });

  it("cleans the text without changing its words", () => {
    expect(cleanReviewText("  hello\r\n\r\n\r\n\r\nworld \u0007 ok  ")).toBe("hello\n\nworld ok");
  });
});

describe("communityCue", () => {
  it("gives a category-specific prompt that asks for firsthand detail, with a generic fallback", () => {
    expect(communityCue("electronics")).toMatch(/battery/i);
    expect(communityCue("running_shoes")).toMatch(/miles/i);
    expect(communityCue("no_such_category")).toMatch(/what did you use it for/i);
  });
});

describe("SlidingWindowLimiter", () => {
  it("allows up to the limit inside the window, then blocks with a retry time", () => {
    const now = 0;
    const limiter = new SlidingWindowLimiter(3, 10_000, () => now);
    expect(limiter.check("a").allowed).toBe(true);
    expect(limiter.check("a").allowed).toBe(true);
    expect(limiter.check("a").allowed).toBe(true);
    const blocked = limiter.check("a");
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
  });

  it("frees capacity as the window moves and keeps keys independent", () => {
    let now = 0;
    const limiter = new SlidingWindowLimiter(1, 1_000, () => now);
    expect(limiter.check("a").allowed).toBe(true);
    expect(limiter.check("a").allowed).toBe(false);
    expect(limiter.check("b").allowed).toBe(true);
    now = 1_500;
    expect(limiter.check("a").allowed).toBe(true);
  });
});
