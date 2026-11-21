import { describe, expect, it } from "vitest";
import { formatPrice, hasVerifiedUsdPrice, isHandCheckedPrice, isListedPrice, priceDisplayLabel } from "./formatPrice";

describe("formatPrice", () => {
  it("formats a verified USD price", () => {
    expect(formatPrice({ priceCurrency: "USD", priceAmountCents: 1999 })).toBe("$19.99");
  });

  it("returns 'Price unavailable' for a null price", () => {
    expect(formatPrice({ priceCurrency: null, priceAmountCents: null })).toBe("Price unavailable");
  });

  it("returns 'Price unavailable' for a non-USD currency, never converting", () => {
    expect(formatPrice({ priceCurrency: "INR", priceAmountCents: 39900 })).toBe("Price unavailable");
  });
});

describe("hasVerifiedUsdPrice", () => {
  it("is true only for a real USD cents amount", () => {
    expect(hasVerifiedUsdPrice({ priceCurrency: "USD", priceAmountCents: 1999 })).toBe(true);
    expect(hasVerifiedUsdPrice({ priceCurrency: "USD", priceAmountCents: null })).toBe(false);
    expect(hasVerifiedUsdPrice({ priceCurrency: "INR", priceAmountCents: 1999 })).toBe(false);
  });
});

describe("hand-checked prices", () => {
  it("labels a price an operator checked on Amazon, with the month", () => {
    const product = { priceText: "Price checked on Amazon by hand (2026-11-20)", priceObservedAt: "2026-11-20T00:00:00.000Z" };
    expect(isHandCheckedPrice(product)).toBe(true);
    expect(isListedPrice(product)).toBe(false);
    expect(priceDisplayLabel(product)).toBe("Checked on Amazon (Nov 2026)");
  });
});

describe("isListedPrice / priceDisplayLabel", () => {
  it("is true for the Amazon Reviews 2023 historical snapshot label", () => {
    const product = { priceText: "Listed price as of 2023 (Amazon Reviews 2023 dataset snapshot)" };
    expect(isListedPrice(product)).toBe(true);
    expect(priceDisplayLabel(product)).toBe("Listed price");
  });

  it("adds the source month when the observed date is known", () => {
    const product = {
      priceText: "Listed price as of 2023 (Amazon Reviews 2023 dataset snapshot)",
      priceObservedAt: "2023-09-01T00:00:00.000Z",
    };
    expect(priceDisplayLabel(product)).toBe("Listed price (Sep 2023)");
  });

  it("falls back to the plain label for an unparseable date", () => {
    expect(priceDisplayLabel({ priceText: "Listed price as of 2023", priceObservedAt: "not a date" })).toBe("Listed price");
  });

  it("is false for a null priceText", () => {
    expect(isListedPrice({ priceText: null })).toBe(false);
    expect(priceDisplayLabel({ priceText: null })).toBeNull();
  });

  it("is false for ordinary priceText that doesn't start with 'Listed price'", () => {
    const product = { priceText: "$49.99, was $69.99, 29% off (as recorded in source)" };
    expect(isListedPrice(product)).toBe(false);
    expect(priceDisplayLabel(product)).toBeNull();
  });
});
