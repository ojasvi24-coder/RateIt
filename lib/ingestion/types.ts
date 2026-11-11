import type { CategoryId } from "@/lib/types";

export type ReviewProviderId = "manual_import" | "amazon" | "google" | "reddit" | "amazon_sales_kaggle";

export interface SourceAdapterInfo {
  id: ReviewProviderId;
  label: string;
  /** Short note on what this provider needs to actually connect, shown in /admin. */
  requirements: string;
}

export interface RawImportProductRef {
  identifier?: { type: string; value: string };
  slug?: string;
  /** Only used to create a new product when no existing match is found. */
  create?: {
    name: string;
    brand: string;
    category: CategoryId;
    summary: string;
    priceText?: string;
    identifiers?: { type: string; value: string }[];
    /** Labeled spec-sheet entries, e.g. a source's own reported rating count, kept
     * visibly separate from RateIt's own data. Rendered as-is in the product page's
     * generic specs table. */
    specs?: Record<string, string>;
    images?: { url: string; kind?: "official" | "customer"; attribution?: string; sourceUrl?: string }[];
  };
}

export interface RawImportReview {
  product: RawImportProductRef;
  text: string;
  rating?: number;
  ratingScale?: number;
  sourceType?: "marketplace" | "forum" | "video" | "creator";
  sourceName: string;
  sourceUrl?: string;
  externalReviewId?: string;
  disclosure?: "none_stated" | "sponsored" | "incentivized" | "affiliate";
  reviewerContextTags?: string[];
  publishedAt?: string;
  attributeMentions?: {
    attribute: string;
    polarity: "positive" | "negative" | "mixed";
    note: string;
  }[];
  /** Reference only, never a downloaded/re-hosted copy. "official" is reserved for
   * manufacturer/retailer imagery; a forum source like Reddit can only ever produce
   * "customer" media, never "official". */
  media?: { url: string; kind: "official" | "customer" }[];
}

export type IngestionStatus = "running" | "success" | "partial" | "failed" | "not_configured";

export interface IngestionSummary {
  runId: string;
  status: IngestionStatus;
  itemsFound: number;
  itemsImported: number;
  itemsDuplicate: number;
  itemsUnmatched: number;
  errorMessage?: string;
}

/**
 * A source adapter turns provider-specific data into RawImportReview rows that the
 * ingestion engine can validate, dedupe, match to a product, and persist. Only
 * ManualImportAdapter is wired to real input right now; the others are typed stubs that
 * report what credentials they would need, per CLAUDE.md: never substitute invented
 * reviews for a source we cannot actually reach.
 */
export interface SourceAdapter {
  info: SourceAdapterInfo;
  isConfigured(): boolean;
  fetchRaw(input: unknown): Promise<RawImportReview[]>;
}
