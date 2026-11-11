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
