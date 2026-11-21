import { describe, expect, it } from "vitest";
import { coachReview } from "./coach";

describe("coachReview", () => {
  it("asks for the first step on an empty review", () => {
    const result = coachReview("");
    expect(result.counts).toBe(false);
    expect(result.met).toBe(0);
    expect(result.nudge).toMatch(/what you used it for/i);
  });

  it("tells generic praise what to add, and says it will not count", () => {
    const result = coachReview("Really great product, would buy it again for sure and highly recommend.");
    expect(result.counts).toBe(false);
    expect(result.nudge).toMatch(/what was good/i);
  });

  it("credits a specific review and names the checks it covers", () => {
    const text = "I used it daily for two months on my commute: the battery lasts about 9 hours, but the left earcup got loose.";
    const result = coachReview(text);
    expect(result.counts).toBe(true);
    expect(Object.fromEntries(result.checks.map((c) => [c.id, c.met]))).toEqual({ purpose: true, duration: true, detail: true, downside: true });
    expect(result.met).toBe(4);
    expect(result.nudge).toBeNull();
  });

  it("suggests the one missing basic on a review that already counts", () => {
    const result = coachReview("The battery lasts about nine hours of video playback and charges fully in under two hours.");
    expect(result.counts).toBe(true);
    expect(result.nudge).toBeTruthy();
    expect(result.met).toBeLessThan(4);
  });

  it("is the same rule the server uses for whether a review counts", () => {
    expect(coachReview("Free gift! Contact me on whatsapp me 555-123-4567 for promo code deals today.").counts).toBe(false);
  });
});
