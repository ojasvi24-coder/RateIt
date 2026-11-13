/**
 * Tunable catalog-eligibility settings. Kept in one place so the shared gate
 * (lib/matching/eligibility.ts), the repair tooling, the audit, and the tests all read the
 * same number.
 */

/** A product needs at least this many distinct, substantive reviews to be shown to a
 * shopper. A starting threshold, not a verified optimum: override with CATALOG_MIN_REVIEWS. */
export const DEFAULT_MIN_QUALIFYING_REVIEWS = 5;

export function getMinQualifyingReviews(): number {
  const raw = process.env.CATALOG_MIN_REVIEWS;
  if (raw === undefined || raw.trim() === "") return DEFAULT_MIN_QUALIFYING_REVIEWS;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed >= 1 ? parsed : DEFAULT_MIN_QUALIFYING_REVIEWS;
}
