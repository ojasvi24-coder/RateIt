const PRICE_UNAVAILABLE = "Price unavailable";

/**
 * How long a price may be shown. A price checked more than this many days ago is not shown: the
 * page says "Price unavailable" and when the price was last checked, because showing a price that
 * may be months out of date would be a guess (CLAUDE.md rule 4). The stored price is kept, so
 * checking it again brings it back.
 */
export const PRICE_FRESH_DAYS = 30;

/** When the price was last checked: an ISO string, a Date, or null when never recorded. */
type Observed = string | Date | null;

function toTime(value: Observed | undefined): number | null {
  if (!value) return null;
  const time = (value instanceof Date ? value : new Date(value)).getTime();
  return Number.isNaN(time) ? null : time;
}

/** True when the price was checked within PRICE_FRESH_DAYS. A price with no check date is not fresh. */
export function isPriceFresh(product: { priceObservedAt: Observed }, now: Date = new Date()): boolean {
  const checked = toTime(product.priceObservedAt);
  if (checked === null) return false;
  return (now.getTime() - checked) / 86_400_000 <= PRICE_FRESH_DAYS;
}

/** A stored USD amount, whatever its age. */
export function hasVerifiedUsdPrice(product: {
  priceCurrency: string | null;
  priceAmountCents: number | null;
}): boolean {
  return product.priceCurrency === "USD" && product.priceAmountCents !== null;
}

/** A stored USD amount that was checked recently enough to show. */
export function hasCurrentUsdPrice(
  product: { priceCurrency: string | null; priceAmountCents: number | null; priceObservedAt: Observed },
  now: Date = new Date(),
): boolean {
  return hasVerifiedUsdPrice(product) && isPriceFresh(product, now);
}

/**
 * Primary customer-facing price string. Renders a USD amount that was checked in the last
 * PRICE_FRESH_DAYS days, or the literal "Price unavailable" otherwise (no price, not USD, or too
 * old). Never falls back to priceText (an as-recorded-in-source string that may be stale).
 */
export function formatPrice(
  product: { priceCurrency: string | null; priceAmountCents: number | null; priceObservedAt: Observed },
  now: Date = new Date(),
): string {
  if (hasCurrentUsdPrice(product, now)) {
    return `$${(product.priceAmountCents! / 100).toFixed(2)}`;
  }
  return PRICE_UNAVAILABLE;
}

/**
 * True for a price that is real, but recorded from a historical dataset snapshot rather than
 * observed live (see lib/datasets/amazonReviews2023.ts's AMAZON_REVIEWS_2023_PRICE_TEXT).
 */
export function isListedPrice(product: { priceText: string | null }): boolean {
  return (product.priceText ?? "").startsWith("Listed price");
}

/**
 * True for a price an operator checked by hand on Amazon and entered with
 * scripts/catalog-set-price.ts or catalog-apply-checks.ts. It is a real USD price with a real check
 * date, but still a moment in time: Amazon can change it at any time.
 */
export function isHandCheckedPrice(product: { priceText: string | null }): boolean {
  return (product.priceText ?? "").startsWith("Price checked on Amazon");
}

/** "Sep 2023" from an ISO date string or Date, or null when absent or unparseable. */
function formatSourceMonth(value: Observed | undefined): string | null {
  const time = toTime(value);
  if (time === null) return null;
  return new Date(time).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
}

/**
 * A short, plain-text note that sits next to the price from formatPrice(). Text, never color alone.
 *  - Too old to show: "Last checked Sep 2023" (or "Last checked date unknown"), shown beside
 *    "Price unavailable".
 *  - Fresh and entered by hand: "Checked on Amazon (Nov 2026)".
 *  - Fresh and from a dataset snapshot: "Listed price (Nov 2026)".
 * Returns null when there is nothing to add (for example no price was ever recorded).
 */
export function priceDisplayLabel(
  product: { priceText: string | null; priceObservedAt?: Observed },
  now: Date = new Date(),
): string | null {
  const observed = product.priceObservedAt ?? null;
  const month = formatSourceMonth(observed);
  if (!isPriceFresh({ priceObservedAt: observed }, now)) {
    if (month) return `Last checked ${month}`;
    return product.priceText ? "Last checked date unknown" : null;
  }
  if (isHandCheckedPrice(product)) return month ? `Checked on Amazon (${month})` : "Checked on Amazon";
  if (isListedPrice(product)) return month ? `Listed price (${month})` : "Listed price";
  return null;
}
