/**
 * The founder decided the brief's "every displayed product needs a verified price and a
 * working, non-placeholder image" applies only to products created by new imports
 * (amazon_reviews_2023, sephora_skincare), not to the existing catalog. CLAUDE.md rule 4
 * and lib/matching/eligibility.ts's customerFacingWhere() stay as they are; this is a
 * separate, stricter check the new importers call themselves, before they ever build a
 * row's `create` block for lib/datasets/publish.ts, not a change to the shared eligibility
 * gate every other source also goes through.
 */

export type StrictGateFailureReason = "no_positive_price" | "no_real_image";

export interface StrictGateInput {
  priceAmountCents: number | null | undefined;
  priceCurrency: string | null | undefined;
  images: { url: string }[] | null | undefined;
}

export interface StrictGateResult {
  eligible: boolean;
  reason?: StrictGateFailureReason;
}

/**
 * A "real image" here means a non-empty, http(s) URL. This does not check the allowed-host
 * list in lib/imageHosts.ts (that gate runs at render time in components/ProductPhoto.tsx
 * for every product, old and new, so it stays a single source of truth there); this check
 * exists only to refuse creating a product with no image URL at all.
 */
function hasRealImage(images: { url: string }[] | null | undefined): boolean {
  if (!images || images.length === 0) return false;
  return images.some((img) => /^https?:\/\//.test(img.url.trim()));
}

export function evaluateStrictCreateEligibility(input: StrictGateInput): StrictGateResult {
  const hasPositivePrice =
    input.priceCurrency === "USD" && typeof input.priceAmountCents === "number" && input.priceAmountCents > 0;
  if (!hasPositivePrice) return { eligible: false, reason: "no_positive_price" };
  if (!hasRealImage(input.images)) return { eligible: false, reason: "no_real_image" };
  return { eligible: true };
}
