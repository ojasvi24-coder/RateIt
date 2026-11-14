export type SourceType = "marketplace" | "forum" | "video" | "creator" | "community";

export type Disclosure = "none_stated" | "sponsored" | "incentivized" | "affiliate";

export type Polarity = "positive" | "negative" | "mixed";

/**
 * Category ids are data, not code: each one is defined by a config file under
 * /data/categories (see lib/matching/categories.ts), so adding a category is a content
 * change, not a type change. Kept as a plain string rather than a literal union so the
 * type system does not need to grow every time a category is added.
 */
export type CategoryId = string;

/**
 * Attribute keys are category-scoped vocabulary (e.g. "comfort" for headphones,
 * "cushioning" for running shoes), defined per category in /data/categories. Kept as a
 * plain string rather than a global literal union so categories stay data, not code.
 */
export type AttributeKey = string;

export interface AttributeMention {
  attribute: AttributeKey;
  polarity: Polarity;
  /** Short quoted or paraphrased evidence, must trace back to the review text. */
  note: string;
}

export interface ReviewMediaItem {
  id: string;
  url: string;
  kind: "customer_photo" | string;
  attribution: string | null;
  sourceUrl: string | null;
  verified: boolean;
}

export interface Review {
  id: string;
  productId: string;
  text: string;
  /** On whatever scale the source used; see ratingScale. */
  rating?: number;
  /** The max of the source's original scale, e.g. 5 or 10. Needed to normalize fairly. */
  ratingScale?: number;
  sourceType: SourceType;
  sourceName: string;
  /** External link to the original review, when the source permits linking out. */
  url?: string;
  disclosure: Disclosure;
  reviewerContextTags: string[];
  attributeMentions: AttributeMention[];
  /** ISO date string, or null if the source did not provide one. */
  publishedAt: string | null;
  /** Real customer-submitted photos tied to this review. Empty until a source provides them. */
  media: ReviewMediaItem[];
  /** Null means the source doesn't carry this signal, never a guessed false. */
  verifiedPurchase: boolean | null;
  /** Real helpful-vote or similar count from the source. Null means not stated. */
  helpfulVotes: number | null;
  /** lib/matching/reviewQuality.ts's heuristic score. Null means not yet scored, treated
   * as a neutral multiplier of 1 by lib/matching/index.ts's reviewWeight(). */
  qualityScore: number | null;
}

/**
 * A rating aggregated from this app's own stored reviews (never a number copied from a
 * source's own displayed average). Each source review's rating is normalized to /5 using
 * its own ratingScale before averaging, so mixed-scale sources are not blended unfairly.
 * sampleSize counts only reviews that had a rating; totalReviews is the full evidence
 * count, so a thin sampleSize relative to totalReviews is visible, not hidden.
 */
export interface AggregateRating {
  average: number | null;
  sampleSize: number;
  totalReviews: number;
}

export interface Product {
  id: string;
  name: string;
  brand: string;
  priceText: string | null;
  summary: string;
  category: CategoryId;
  /** One level finer than category. Null unless a source's own real taxonomy gave a value. */
  subcategory: string | null;
  /** "draft" (newly ingested, pending review) or "published" (shown in search/results). */
  status: "draft" | "published";
  /** Category-specific spec sheet, e.g. { "Battery life": "30 hours" }. Null if none stated. */
  specs: Record<string, string> | null;
  images: ProductImage[];
  /** "fictional_seed" (never customer-facing) or "real_import". See lib/matching/eligibility.ts. */
  dataOrigin: string;
  /** ISO 3166-1 alpha-2, e.g. "US". Null means not stated, never guessed. */
  availabilityCountry: string | null;
  /** ISO 4217, e.g. "USD". Null means no currency could be parsed from the source. */
  priceCurrency: string | null;
  /** Integer cents. Null means "Price unavailable" should render. */
  priceAmountCents: number | null;
  priceObservedAt: string | null;
  /** The retailer's own aggregate rating as recorded in source, kept structurally
   * separate from this app's own computeAggregateRating. */
  retailerRatingAverage: number | null;
  retailerRatingCount: number | null;
  retailerRatingSource: string | null;
  retailerRatingObservedAt: string | null;
  /** Bumped on every community-review write for this product; part of the answer-cache key. */
  reviewVersion?: number;
}

export interface ProductImage {
  id: string;
  url: string;
  kind: "official" | "customer" | "placeholder";
  attribution: string | null;
  sourceUrl: string | null;
  verified: boolean;
}

export type PriorityKey = string;

export interface PriorityDefinition {
  key: PriorityKey;
  label: string;
  attribute: AttributeKey;
  /** Context tags that should receive extra weight for this priority. */
  contextBoost: string[];
  synonyms: string[];
}

export interface SubcategoryDefinition {
  key: string;
  label: string;
  /** Matched against a product's own subcategory/category taxonomy string, case-insensitive
   * substring match. Never invented; comes from a real source taxonomy value. */
  matchKeywords: string[];
}

export interface CategoryConfig {
  category: CategoryId;
  label: string;
  priorities: PriorityDefinition[];
  contextTagLabels: Record<string, string>;
  /** Optional: only categories with real imported subcategory data declare these. */
  subcategories?: SubcategoryDefinition[];
}

export type FitLabel = "good_fit" | "trade_off" | "mixed" | "not_enough_reviews";

export interface AttributeFit {
  attribute: AttributeKey;
  priorityKey: PriorityKey;
  label: FitLabel;
  summary: string;
  supportingReviewIds: string[];
}

export interface Conflict {
  attribute: AttributeKey;
  positiveReviewIds: string[];
  negativeReviewIds: string[];
  summary: string;
}

export interface NotStatedItem {
  attribute: AttributeKey;
  reason: string;
}

export interface MatchReason {
  reviewId: string;
  reason: string;
  isKeywordMatch?: boolean;
}

export interface Insight {
  productId: string;
  priorities: PriorityKey[];
  overallFitLabel: FitLabel;
  overallSummary: string;
  goodFit: AttributeFit[];
  tradeOffs: AttributeFit[];
  conflicts: Conflict[];
  notStated: NotStatedItem[];
  matchReasons: MatchReason[];
  score: number;
}

export interface FeedbackSubmission {
  id: string;
  whatYouBought: string;
  whereYouResearched: string;
  whatWasConfusing: string;
  submittedAt: string;
}
