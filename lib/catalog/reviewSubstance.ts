/**
 * Decides whether one review counts toward a product's visibility threshold. A documented
 * heuristic, not a model: a review counts when it is long enough to say something, is not
 * spam or shipping-only, is not boilerplate praise, and contains a concrete, firsthand
 * observation about the product (battery life, fit, durability, performance, a measured
 * number). Verified purchase and helpful votes are supporting signals for choosing which
 * reviews to import (see scripts/enrich-from-amazon-2023.ts), not a way to pass this check.
 *
 * Pure and dependency-free so the importer, the eligibility refresh, and the tests all use
 * the exact same rule.
 */

export const MIN_SUBSTANTIVE_WORDS = 12;

export type InsubstantialReason =
  | "empty"
  | "too_short"
  | "spam"
  | "shipping_only"
  | "generic_praise"
  | "no_concrete_detail";

/** Lowercase, strip punctuation, collapse whitespace: the key two reviews share when they
 * are the same words with different casing, spacing or punctuation. */
export function normalizeForDistinct(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Contact details and promotion. A bare link is not spam on its own (reviewers paste photo
 * links); links are stripped before the text is judged, and three or more links is spam.
 * "whatsapp" alone is not spam either, since reviewers name the app when talking about a
 * phone. */
const SPAM_PATTERNS: RegExp[] = [
  /[\w.+-]+@[\w-]+\.[\w.]+/,
  /\b(click here|promo code|discount code|coupon code|free gift|dm me|visit my|follow me|subscribe to my|contact me on|message me on|add me on|whatsapp me)\b/i,
  /\b\d{3}[-.\s]?\d{3}[-.\s]?\d{4}\b/,
  /([a-z0-9])\1{5,}/i,
];

const URL_PATTERN = /(https?:\/\/|www\.)\S+/gi;

const SHIPPING_WORDS =
  /\b(ship|shipped|shipping|delivery|delivered|arrived|arrive|package|packaging|packaged|box|boxed|seller|courier|ups|fedex|usps|carrier|on time|late)\b/i;

const GENERIC_PHRASES = [
  "great product",
  "fast shipping",
  "highly recommend",
  "love it",
  "love this",
  "works great",
  "good quality",
  "as described",
  "five stars",
  "would buy again",
  "exactly what i needed",
  "very happy",
  "works well",
  "nice product",
  "good product",
  "great value",
  "happy with",
  "worth the money",
  "as expected",
];

/** Words that name something a shopper can actually observe about a product. */
const OBSERVATION_TERMS = new Set(
  (
    "battery charge charging charger charged sound audio bass treble volume music mic microphone call calls " +
    "screen display brightness resolution picture camera photo photos video lens zoom focus " +
    "fit fits fitting comfortable comfort size sizing weight heavy light lightweight tight loose " +
    "durable durability broke broken cracked scratched scratch stopped died lasted lasts lasting sturdy flimsy build built material plastic metal " +
    "setup install installed installation connect connected connection bluetooth wifi pairing paired signal range " +
    "speed fast slow lag latency performance performs processor memory storage ram boot " +
    "noise noisy quiet cancelling cancellation fan heat hot warm cable cord port ports plug usb hdmi button buttons " +
    "keyboard keys typing mouse trackpad speaker speakers headphones earbuds ear ears cushion band strap " +
    "refresh gaming games game frame frames fps temperature cooling cool overheating warranty replacement defective " +
    "dropped drop drops cushioning cushion heel toe toes foot feet arch sole soles grip traction shoe shoes sneakers fabric stitching seam seams zipper shrink shrunk wash washed washing color colour scent smell fragrance skin moisturizing texture absorbs residue flavor taste " +
    "handle handles blade nonstick clean cleaning dishwasher pan pot lid controller joystick analog drift trigger thumbstick pieces puzzle toy toys " +
    "comfy snug roomy narrow wide stretch lining pockets pocket strap straps leather cotton polyester oil dry sensitive irritation breakout lather"
  ).split(" "),
);

const FIRST_PERSON = /\b(i|i've|ive|i'm|im|my|we|we've|our|me)\b/i;
const USAGE_CONTEXT =
  /(daily|every day|each day|commut\w*|flight|travel\w*|gym|workout|work from home|office|school|run|running|ran|hike|hiking|trip|week|weeks|month|months|year|years|still works|still working|held up|holds up|no issues?)/i;
const TIME_MARKER =
  /\b(after|for|since|over|within)\s+(a|an|about|almost|nearly|\d+|one|two|three|four|five|six|several|few)\s+(day|days|week|weeks|month|months|year|years)\b/i;
const NUMBER_WITH_UNIT =
  /\b\d+(?:\.\d+)?\s?(?:hours?|hrs?|h|minutes?|mins?|days?|weeks?|months?|years?|gb|tb|mb|mah|w|watts?|hz|ghz|mhz|inch|inches|in|ft|feet|mm|cm|fps|mp|lbs?|oz|db|nits?|%|k)\b/i;

function words(normalized: string): string[] {
  return normalized.split(" ").filter(Boolean);
}

function isSpam(text: string, normalized: string): boolean {
  if (SPAM_PATTERNS.some((p) => p.test(text))) return true;
  if ((text.match(URL_PATTERN) ?? []).length >= 3) return true;
  const letters = text.replace(/[^A-Za-z]/g, "");
  if (letters.length >= 25 && letters.replace(/[^A-Z]/g, "").length / letters.length > 0.8) return true;
  const w = words(normalized);
  if (w.length >= 8) {
    const counts = new Map<string, number>();
    for (const word of w) counts.set(word, (counts.get(word) ?? 0) + 1);
    const top = Math.max(...counts.values());
    if (top / w.length > 0.5) return true;
  }
  return false;
}

/** Returns null when the review is substantive, otherwise the first reason it is not. */
export function whyInsubstantial(rawText: string | null | undefined): InsubstantialReason | null {
  if (!rawText || !rawText.trim()) return "empty";
  if (isSpam(rawText, normalizeForDistinct(rawText))) return "spam";
  const text = rawText.replace(URL_PATTERN, " ");
  const normalized = normalizeForDistinct(text);
  const w = words(normalized);
  if (w.length === 0) return "empty";
  if (w.length < MIN_SUBSTANTIVE_WORDS) return "too_short";

  const observationHits = w.filter((word) => OBSERVATION_TERMS.has(word)).length;
  const hasUnit = NUMBER_WITH_UNIT.test(text);

  if (SHIPPING_WORDS.test(text) && observationHits === 0 && !hasUnit) return "shipping_only";

  const generic = GENERIC_PHRASES.some((phrase) => normalized.includes(phrase));
  const firstPerson = FIRST_PERSON.test(text);
  const timeMarker = TIME_MARKER.test(text);

  const usage = USAGE_CONTEXT.test(text);
  const concrete =
    hasUnit ||
    observationHits >= 2 ||
    (observationHits >= 1 && (firstPerson || timeMarker || usage)) ||
    (timeMarker && firstPerson);
  if (!concrete) return generic ? "generic_praise" : "no_concrete_detail";
  return null;
}

export function isSubstantiveReview(text: string | null | undefined): boolean {
  return whyInsubstantial(text) === null;
}

/** Number of distinct (by normalized text) substantive reviews in a list. */
export function countDistinctSubstantive(reviews: { text: string }[]): number {
  const seen = new Set<string>();
  for (const review of reviews) {
    if (!isSubstantiveReview(review.text)) continue;
    seen.add(normalizeForDistinct(review.text));
  }
  return seen.size;
}
