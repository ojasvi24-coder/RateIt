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
 * True for a price an operator checked by hand on Amazon and entered with
 * scripts/catalog-set-price.ts. It is a real USD price with a real check date, but still a
 * moment in time: Amazon can change it at any time.
 */
export function isHandCheckedPrice(product: { priceText: string | null }): boolean {
  return (product.priceText ?? "").startsWith("Price checked on Amazon");
}

/** "Sep 2023" from an ISO date string, or null when absent or unparseable. */
function formatSourceMonth(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
}

/**
 * A short, plain-text qualifier for a listed (historical, non-live) price, meant to sit next
 * to the dollar amount from formatPrice(): "Listed price (Sep 2023)" when the source date is
 * known, "Listed price" when it is not. Text, never color alone. Returns null when the price
 * is not a listed/historical one, so callers render nothing extra for an ordinary verified
 * price.
 */
export function priceDisplayLabel(product: {
  priceText: string | null;
  priceObservedAt?: string | null;
}): string | null {
  if (isHandCheckedPrice(product)) {
    const checked = formatSourceMonth(product.priceObservedAt);
    return checked ? `Checked on Amazon (${checked})` : "Checked on Amazon";
  }
  if (!isListedPrice(product)) return null;
  const month = formatSourceMonth(product.priceObservedAt);
  return month ? `Listed price (${month})` : "Listed price";
}
