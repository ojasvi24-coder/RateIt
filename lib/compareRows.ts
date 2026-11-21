import { formatPrice, hasCurrentUsdPrice, isHandCheckedPrice, priceDisplayLabel } from "@/lib/formatPrice";
import type { AggregateRating, Product } from "@/lib/types";

/**
 * The facts shown side by side on the compare page, read from catalog fields only (never from a
 * generated summary), so they render whether or not any AI call works. Pure and tested.
 */

export interface FactRow {
  label: string;
  values: string[];
  /** "glance" rows are the headline facts; "specs" rows come from the product's spec sheet. */
  group: "glance" | "specs";
}

function priceCell(product: Product): string {
  const label = priceDisplayLabel(product);
  return label ? `${formatPrice(product)} (${label})` : formatPrice(product);
}

function retailerCell(product: Product): string {
  if (product.retailerRatingAverage == null) return "Not stated";
  const count = product.retailerRatingCount != null ? ` from ${product.retailerRatingCount.toLocaleString("en-US")} ratings` : "";
  return `${product.retailerRatingAverage.toFixed(1)} out of 5${count} (${product.retailerRatingSource ?? "retailer"})`;
}

/** Spec-sheet fields from the source that say nothing a shopper can compare (or repeat a headline
 * row), so they are left out of the Specs section. */
const NOISY_SPEC_KEYS = /^(brand|units|number of items|manufacturer|asin|date first available|department|best sellers rank|customer reviews|item part number|model name)$/i;

export function buildFactRows(products: Product[], ratings: Record<string, AggregateRating | undefined>): FactRow[] {
  const rows: FactRow[] = [
    { label: "Price", values: products.map(priceCell), group: "glance" },
    { label: "Brand", values: products.map((p) => p.brand), group: "glance" },
    { label: "Retailer rating", values: products.map(retailerCell), group: "glance" },
    { label: "Reviews on file", values: products.map((p) => String(ratings[p.id]?.totalReviews ?? 0)), group: "glance" },
  ];
  const specKeys: string[] = [];
  for (const product of products) {
    for (const key of Object.keys(product.specs ?? {})) {
      if (!specKeys.includes(key) && !NOISY_SPEC_KEYS.test(key.trim())) specKeys.push(key);
    }
  }
  for (const key of specKeys.slice(0, 8)) {
    rows.push({ label: key, values: products.map((p) => p.specs?.[key] ?? "Not stated"), group: "specs" });
  }
  return rows;
}

export type Highlight = "lowest_price" | "lowest_checked_price" | "top_rated" | "most_reviewed";

export const HIGHLIGHT_LABEL: Record<Highlight, string> = {
  lowest_price: "Lowest listed price",
  lowest_checked_price: "Lowest checked price",
  top_rated: "Top rated",
  most_reviewed: "Most reviews",
};

/** Smallest rating gap that counts as "top rated" rather than a tie, on a 5-point scale. */
const RATING_MARGIN = 0.1;
/** A rating from fewer reviews than this is too thin to crown a product. */
const MIN_RATED_SAMPLE = 3;

/**
 * Honest call-outs for the products being compared, each a plain fact from catalog data and shown
 * only when one product clearly stands out. A tie earns no badge, so nothing is ever forced.
 */
export function compareHighlights(products: Product[], ratings: Record<string, AggregateRating | undefined>): Record<string, Highlight[]> {
  const result: Record<string, Highlight[]> = Object.fromEntries(products.map((p) => [p.id, []]));
  if (products.length < 2) return result;

  // Only prices current enough to show can be compared: a "Price unavailable" product never wins "lowest price".
  const priced = products.filter((p) => hasCurrentUsdPrice(p) && p.priceAmountCents! > 0);
  if (priced.length >= 2) {
    const sorted = [...priced].sort((a, b) => a.priceAmountCents! - b.priceAmountCents!);
    // Prices from a dated snapshot are only "listed" prices. The badge says plain "checked" only when
    // every price being compared was checked on Amazon by hand.
    const allChecked = priced.every(isHandCheckedPrice);
    if (sorted[0].priceAmountCents! < sorted[1].priceAmountCents!) result[sorted[0].id].push(allChecked ? "lowest_checked_price" : "lowest_price");
  }

  const rated = products
    .map((p) => ({ id: p.id, average: ratings[p.id]?.average ?? null, sample: ratings[p.id]?.sampleSize ?? 0 }))
    .filter((r): r is { id: string; average: number; sample: number } => r.average !== null && r.sample >= MIN_RATED_SAMPLE)
    .sort((a, b) => b.average - a.average);
  if (rated.length >= 2 && rated[0].average - rated[1].average >= RATING_MARGIN) result[rated[0].id].push("top_rated");

  const counted = products.map((p) => ({ id: p.id, total: ratings[p.id]?.totalReviews ?? 0 })).sort((a, b) => b.total - a.total);
  if (counted[0].total > counted[1].total) result[counted[0].id].push("most_reviewed");

  return result;
}
