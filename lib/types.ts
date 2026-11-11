export type SourceType = "marketplace" | "forum" | "video" | "creator";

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
  /** "draft" (newly ingested, pending review) or "published" (shown in search/results). */
  status: "draft" | "published";
  /** Category-specific spec sheet, e.g. { "Battery life": "30 hours" }. Null if none stated. */
  specs: Record<string, string> | null;
  images: ProductImage[];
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

export interface CategoryConfig {
  category: CategoryId;
  label: string;
  priorities: PriorityDefinition[];
  contextTagLabels: Record<string, string>;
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
