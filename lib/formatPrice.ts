const PRICE_UNAVAILABLE = "Price unavailable";

/**
 * Primary customer-facing price string. Renders a verified USD amount, or the literal
 * "Price unavailable" otherwise. Never falls back to priceText (an unverified,
 * as-recorded-in-source string that may be in another currency or stale).
 */
export function formatPrice(product: { priceCurrency: string | null; priceAmountCents: number | null }): string {
  if (product.priceCurrency === "USD" && product.priceAmountCents !== null) {
    return `$${(product.priceAmountCents / 100).toFixed(2)}`;
  }
  return PRICE_UNAVAILABLE;
}

export function hasVerifiedUsdPrice(product: {
  priceCurrency: string | null;
  priceAmountCents: number | null;
}): boolean {
  return product.priceCurrency === "USD" && product.priceAmountCents !== null;
}

/**
 * True for a price that is real and verified in the sense hasVerifiedUsdPrice already
 * means, but recorded from a historical dataset snapshot rather than observed live (see
 * lib/datasets/amazonReviews2023.ts's AMAZON_REVIEWS_2023_PRICE_TEXT). Distinct from "Price
 * unavailable": this is a real number, just not necessarily today's number.
 */
export function isListedPrice(product: { priceText: string | null }): boolean {
  return (product.priceText ?? "").startsWith("Listed price");
}

/**
 * A short, plain-text qualifier for a listed (non-live) price, meant to sit next to the
 * dollar amount from formatPrice(). Never color-only: this is text, read by the product's
 * own priceText for the full source-date detail, intended for a title attribute. Returns
 * null when the price is not a listed/historical one, so callers render nothing extra for
 * an ordinary verified price.
 */
export function priceDisplayLabel(product: { priceText: string | null }): string | null {
  return isListedPrice(product) ? "(listed price)" : null;
}
