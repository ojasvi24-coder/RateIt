import { describe, expect, it } from "vitest";
import { evaluateStrictCreateEligibility } from "./strictPublishGate";

describe("evaluateStrictCreateEligibility", () => {
  it("passes a positive USD price with a real image", () => {
    const result = evaluateStrictCreateEligibility({
      priceAmountCents: 1999,
      priceCurrency: "USD",
      images: [{ url: "https://m.media-amazon.com/images/I/example.jpg" }],
    });
    expect(result).toEqual({ eligible: true });
  });

  it("fails when price is missing", () => {
    const result = evaluateStrictCreateEligibility({
      priceAmountCents: null,
      priceCurrency: null,
      images: [{ url: "https://m.media-amazon.com/images/I/example.jpg" }],
    });
    expect(result).toEqual({ eligible: false, reason: "no_positive_price" });
  });

  it("fails when price is zero or negative", () => {
    const result = evaluateStrictCreateEligibility({
      priceAmountCents: 0,
      priceCurrency: "USD",
      images: [{ url: "https://m.media-amazon.com/images/I/example.jpg" }],
    });
    expect(result).toEqual({ eligible: false, reason: "no_positive_price" });
  });

  it("fails when currency is not USD", () => {
    const result = evaluateStrictCreateEligibility({
      priceAmountCents: 1999,
      priceCurrency: "EUR",
      images: [{ url: "https://m.media-amazon.com/images/I/example.jpg" }],
    });
    expect(result).toEqual({ eligible: false, reason: "no_positive_price" });
  });

  it("fails when there are no images", () => {
    const result = evaluateStrictCreateEligibility({
      priceAmountCents: 1999,
      priceCurrency: "USD",
      images: [],
    });
    expect(result).toEqual({ eligible: false, reason: "no_real_image" });
  });

  it("fails when images is null", () => {
    const result = evaluateStrictCreateEligibility({
      priceAmountCents: 1999,
      priceCurrency: "USD",
      images: null,
    });
    expect(result).toEqual({ eligible: false, reason: "no_real_image" });
  });

  it("fails when the only image URL is not http(s)", () => {
    const result = evaluateStrictCreateEligibility({
      priceAmountCents: 1999,
      priceCurrency: "USD",
      images: [{ url: "ftp://example.com/image.jpg" }],
    });
    expect(result).toEqual({ eligible: false, reason: "no_real_image" });
  });

  it("checks price before image, reporting price as the reason when both are missing", () => {
    const result = evaluateStrictCreateEligibility({
      priceAmountCents: null,
      priceCurrency: null,
      images: [],
    });
    expect(result.reason).toBe("no_positive_price");
  });
});
