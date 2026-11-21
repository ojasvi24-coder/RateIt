import { describe, expect, it } from "vitest";
import {
  PRICE_FRESH_DAYS,
  formatPrice,
  hasCurrentUsdPrice,
  hasVerifiedUsdPrice,
  isHandCheckedPrice,
  isListedPrice,
  isPriceFresh,
  priceDisplayLabel,
} from "./formatPrice";

// A fixed "today", so these tests do not depend on the real date.
const NOW = new Date("2026-12-01T12:00:00.000Z");
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString();

const usd = (cents: number | null, observed: string | Date | null) => ({ priceCurrency: "USD" as string | null, priceAmountCents: cents, priceObservedAt: observed });

describe("the 30 day rule", () => {
  it("is 30 days", () => {
    expect(PRICE_FRESH_DAYS).toBe(30);
  });

  it("shows a price checked today, and one checked exactly 30 days ago", () => {
    expect(formatPrice(usd(1999, daysAgo(0)), NOW)).toBe("$19.99");
    expect(formatPrice(usd(1999, daysAgo(30)), NOW)).toBe("$19.99");
  });

  it("stops showing a price on the 31st day", () => {
    expect(formatPrice(usd(1999, daysAgo(31)), NOW)).toBe("Price unavailable");
    expect(isPriceFresh({ priceObservedAt: daysAgo(31) }, NOW)).toBe(false);
  });

  it("does not show a 2023 price", () => {
    expect(formatPrice(usd(2499, "2023-09-01T00:00:00.000Z"), NOW)).toBe("Price unavailable");
  });

  it("does not show a price with no check date, since its age is unknown", () => {
    expect(formatPrice(usd(1999, null), NOW)).toBe("Price unavailable");
    expect(formatPrice(usd(1999, "not a date"), NOW)).toBe("Price unavailable");
  });

  it("accepts a Date as well as an ISO string", () => {
    expect(formatPrice(usd(500, new Date(daysAgo(2))), NOW)).toBe("$5.00");
  });
});

describe("formatPrice", () => {
  it("returns 'Price unavailable' for a null price, even if the check date is recent", () => {
    expect(formatPrice({ priceCurrency: null, priceAmountCents: null, priceObservedAt: daysAgo(1) }, NOW)).toBe("Price unavailable");
  });

  it("returns 'Price unavailable' for a non-USD currency, never converting", () => {
    expect(formatPrice({ priceCurrency: "INR", priceAmountCents: 39900, priceObservedAt: daysAgo(1) }, NOW)).toBe("Price unavailable");
  });
});

describe("hasVerifiedUsdPrice / hasCurrentUsdPrice", () => {
  it("hasVerifiedUsdPrice is true for any stored USD amount, whatever its age", () => {
    expect(hasVerifiedUsdPrice({ priceCurrency: "USD", priceAmountCents: 1999 })).toBe(true);
    expect(hasVerifiedUsdPrice({ priceCurrency: "USD", priceAmountCents: null })).toBe(false);
    expect(hasVerifiedUsdPrice({ priceCurrency: "INR", priceAmountCents: 1999 })).toBe(false);
  });

  it("hasCurrentUsdPrice also needs a recent check", () => {
    expect(hasCurrentUsdPrice(usd(1999, daysAgo(5)), NOW)).toBe(true);
    expect(hasCurrentUsdPrice(usd(1999, daysAgo(400)), NOW)).toBe(false);
    expect(hasCurrentUsdPrice(usd(null, daysAgo(5)), NOW)).toBe(false);
  });
});

describe("priceDisplayLabel", () => {
  const listed = "Listed price as of 2023 (Amazon Reviews 2023 dataset snapshot)";

  it("says when an old price was last checked, next to 'Price unavailable'", () => {
    expect(priceDisplayLabel({ priceText: listed, priceObservedAt: "2023-09-01T00:00:00.000Z" }, NOW)).toBe("Last checked Sep 2023");
  });

  it("says the date is unknown when a stored price has no check date", () => {
    expect(priceDisplayLabel({ priceText: listed, priceObservedAt: null }, NOW)).toBe("Last checked date unknown");
    expect(priceDisplayLabel({ priceText: listed, priceObservedAt: "not a date" }, NOW)).toBe("Last checked date unknown");
  });

  it("keeps the 'Checked on Amazon' label for a fresh price entered by hand", () => {
    const product = { priceText: "Price checked on Amazon by hand (2026-11-20)", priceObservedAt: "2026-11-20T00:00:00.000Z" };
    expect(isHandCheckedPrice(product)).toBe(true);
    expect(isListedPrice(product)).toBe(false);
    expect(priceDisplayLabel(product, NOW)).toBe("Checked on Amazon (Nov 2026)");
  });

  it("turns the same hand-checked price into 'Last checked' once it is older than 30 days", () => {
    const product = { priceText: "Price checked on Amazon by hand (2026-11-20)", priceObservedAt: "2026-11-20T00:00:00.000Z" };
    const later = new Date("2026-12-25T00:00:00.000Z");
    expect(priceDisplayLabel(product, later)).toBe("Last checked Nov 2026");
    expect(formatPrice({ priceCurrency: "USD", priceAmountCents: 2499, priceObservedAt: product.priceObservedAt }, later)).toBe("Price unavailable");
  });

  it("labels a fresh dataset price as listed, with its month", () => {
    expect(priceDisplayLabel({ priceText: listed, priceObservedAt: daysAgo(3) }, NOW)).toBe("Listed price (Nov 2026)");
  });

  it("adds nothing when no price was ever recorded or the text is ordinary", () => {
    expect(priceDisplayLabel({ priceText: null }, NOW)).toBeNull();
    expect(priceDisplayLabel({ priceText: "$49.99, was $69.99 (as recorded in source)", priceObservedAt: daysAgo(2) }, NOW)).toBeNull();
    expect(isListedPrice({ priceText: null })).toBe(false);
  });
});
