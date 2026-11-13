import { createGunzip } from "zlib";
import { Readable } from "stream";
import { createInterface } from "readline";
import type { RetailRow } from "@/lib/datasets/stageRetailRows";
import { evaluateStrictCreateEligibility } from "@/lib/datasets/strictPublishGate";

/**
 * Direct-HTTP+gzip streaming reader and parent_asin join for McAuley-Lab's Amazon Reviews
 * 2023 (amazon-reviews-2023.github.io). This dataset requires a custom Python loading
 * script and has no Parquet export, so lib/datasets/huggingface.ts's datasets-server route
 * (confirmed against the live API, see lib/datasets/sources.ts's disabled "amazon_dataset"
 * entry) cannot reach it. The dataset's own site, separately, offers direct per-category
 * .jsonl.gz downloads with no license for the data itself (confirmed by reading the
 * official site, its GitHub repo's LICENSE file, which covers code only, and the Hugging
 * Face card, none of which name a data license). See DECISIONS.md: treated under this
 * project's established precedent for exactly this situation, local non-commercial dev use
 * only, the same as grikomsn_cellphones/walmart_promptcloud/datafiniti_electronics.
 */

const AMAZON_2023_BASE_URL = "https://mcauleylab.ucsd.edu/public_datasets/data/amazon_2023/raw";

export interface StreamGzipJsonlOptions {
  /** Stop after yielding this many parsed rows, aborting the underlying fetch rather than
   * reading the rest of a multi-GB file. A genuine early stop, not "download everything
   * then slice". */
  rowLimit: number;
}

const STREAM_MAX_ATTEMPTS = 3;

/**
 * Streams a remote gzipped JSONL file, yielding parsed rows up to rowLimit. Uses only Node
 * builtins (zlib, readline, global fetch), no new dependency, per CLAUDE.md's "keep
 * dependencies lean" rule.
 *
 * Retries on a mid-stream network failure (observed live: a dropped connection,
 * UND_ERR_SOCKET, partway through a large meta-prefix read), mirroring the retry pattern
 * already established in lib/datasets/huggingface.ts's getWithRetry. The server offers no
 * byte-range resume, so a retry re-fetches from the start and skips the lines already
 * yielded in a prior attempt, rather than re-yielding duplicates; this redoes some network
 * transfer but is bounded by rowLimit either way, never re-reading past where this attempt
 * would have stopped anyway.
 */
export async function* streamGzipJsonl<T = unknown>(
  url: string,
  options: StreamGzipJsonlOptions,
): AsyncGenerator<T> {
  let totalYielded = 0;

  for (let attempt = 1; attempt <= STREAM_MAX_ATTEMPTS; attempt++) {
    const controller = new AbortController();
    let res: Response;
    try {
      res = await fetch(url, { signal: controller.signal });
    } catch (error) {
      if (attempt >= STREAM_MAX_ATTEMPTS) throw error;
      await new Promise((r) => setTimeout(r, 500 * attempt));
      continue;
    }
    if (!res.ok || !res.body) {
      throw new Error(`Failed to fetch ${url}: ${res.status} ${res.statusText}`);
    }

    const nodeStream = Readable.fromWeb(res.body as never);
    const gunzip = createGunzip();
    // A raw socket close (observed live: UND_ERR_SOCKET) emits 'error' directly on
    // nodeStream. .pipe() does not forward that to its destination on its own, and an
    // EventEmitter 'error' with no listener crashes the process instead of surfacing where
    // this function already catches errors below. Forwarding it into gunzip.destroy makes
    // readline's iteration below throw it normally, through the one catch path.
    nodeStream.on("error", (err) => gunzip.destroy(err));
    nodeStream.pipe(gunzip);
    const rl = createInterface({ input: gunzip });

    let skipRemaining = totalYielded;
    try {
      for await (const line of rl) {
        if (!line.trim()) continue;
        if (skipRemaining > 0) {
          skipRemaining--;
          continue;
        }
        let parsed: T;
        try {
          parsed = JSON.parse(line) as T;
        } catch {
          continue;
        }
        yield parsed;
        totalYielded++;
        if (totalYielded >= options.rowLimit) return;
      }
      return; // reached the real end of the stream before rowLimit, nothing left to retry
    } catch (error) {
      if (attempt >= STREAM_MAX_ATTEMPTS) throw error;
      await new Promise((r) => setTimeout(r, 500 * attempt));
    } finally {
      rl.close();
      gunzip.destroy();
      nodeStream.destroy();
      controller.abort();
    }
  }
}

export interface AmazonMetaImage {
  thumb?: string;
  large?: string;
  variant?: string;
  hi_res?: string | null;
}

/** Real field names confirmed live on 2026-11-13 by fetching and gunzipping actual rows
 * from All_Beauty, Electronics, Video_Games, and Amazon_Fashion; see DECISIONS.md. */
export interface AmazonMetaRow {
  main_category?: string;
  title?: string;
  average_rating?: number;
  rating_number?: number;
  price?: string | number | null;
  images?: AmazonMetaImage[];
  store?: string;
  categories?: string[];
  details?: Record<string, string>;
  parent_asin: string;
}

export interface AmazonReviewRow {
  rating?: number;
  title?: string;
  text: string;
  asin?: string;
  parent_asin: string;
  user_id?: string;
  timestamp?: number;
  helpful_vote?: number;
  verified_purchase?: boolean;
}

export interface JoinedAmazonRow {
  review: AmazonReviewRow;
  meta: AmazonMetaRow;
}

export interface StreamAmazonCategoryOptions {
  /** How many meta rows to read into the parent_asin -> meta map. This is a bounded
   * prefix of the meta file, not the whole thing: real coverage is partial, and every
   * review whose parent_asin falls outside this prefix is counted, not silently dropped. */
  metaPrefixLimit: number;
  /** Target number of joined rows to collect. */
  reviewLimit: number;
}

export interface StreamAmazonCategoryResult {
  rows: JoinedAmazonRow[];
  metaRowsScanned: number;
  reviewRowsScanned: number;
  reviewRowsSkippedNoMetaMatch: number;
}

/**
 * Builds a parent_asin -> meta row map from a bounded prefix of the category's meta file,
 * then streams the review file, keeping only rows whose parent_asin is in that map, up to
 * reviewLimit. This is a deliberate bounded-prefix join, not a full relational join: most
 * review rows outside the meta prefix window are reported as skipped, not silently
 * dropped, in reviewRowsSkippedNoMetaMatch.
 */
export async function streamAmazonCategory(
  category: string,
  options: StreamAmazonCategoryOptions,
): Promise<StreamAmazonCategoryResult> {
  const metaUrl = `${AMAZON_2023_BASE_URL}/meta_categories/meta_${category}.jsonl.gz`;
  const reviewUrl = `${AMAZON_2023_BASE_URL}/review_categories/${category}.jsonl.gz`;

  const metaByParentAsin = new Map<string, AmazonMetaRow>();
  let metaRowsScanned = 0;
  for await (const row of streamGzipJsonl<AmazonMetaRow>(metaUrl, { rowLimit: options.metaPrefixLimit })) {
    metaRowsScanned++;
    if (row.parent_asin) metaByParentAsin.set(row.parent_asin, row);
  }

  const rows: JoinedAmazonRow[] = [];
  let reviewRowsScanned = 0;
  let reviewRowsSkippedNoMetaMatch = 0;
  // Over-read the review stream, since most reviews' parent_asin won't land in the bounded
  // meta prefix; a hard scan ceiling keeps a low match rate from scanning indefinitely.
  const scanCeiling = Math.max(options.reviewLimit * 50, 5000);
  for await (const row of streamGzipJsonl<AmazonReviewRow>(reviewUrl, { rowLimit: scanCeiling })) {
    reviewRowsScanned++;
    const meta = row.parent_asin ? metaByParentAsin.get(row.parent_asin) : undefined;
    if (!meta) {
      reviewRowsSkippedNoMetaMatch++;
      continue;
    }
    rows.push({ review: row, meta });
    if (rows.length >= options.reviewLimit) break;
  }

  return { rows, metaRowsScanned, reviewRowsScanned, reviewRowsSkippedNoMetaMatch };
}

/** Real Amazon Reviews 2023 category identifiers, verified against the live site, mapped
 * to this project's existing CategoryId values (data/categories/*.json). Never invent a
 * mapping for a category not actually imported. */
export const AMAZON_CATEGORY_MAP: Record<string, string> = {
  Electronics: "electronics",
  Video_Games: "gaming_toys_hobbies",
  All_Beauty: "beauty_personal_care",
  Amazon_Fashion: "clothing_accessories",
  Home_and_Kitchen: "home_kitchen",
};

export type AmazonSkipReason =
  | "no_meta_match_in_prefix"
  | "no_positive_price"
  | "no_real_image"
  | "unmapped_category"
  | "empty_text";

export interface AmazonRowMappingResult {
  row: RetailRow | null;
  skipReason?: AmazonSkipReason;
}

function parsePrice(price: AmazonMetaRow["price"]): number | null {
  if (typeof price === "number" && price > 0) return Math.round(price * 100);
  if (typeof price === "string") {
    const cleaned = price.replace(/[^0-9.]/g, "");
    const parsed = Number.parseFloat(cleaned);
    if (Number.isFinite(parsed) && parsed > 0) return Math.round(parsed * 100);
  }
  return null;
}

/** A fixed, documented snapshot date, not import wall-clock time: this is historical
 * dataset content, and reporting it as "observed now" would overstate its freshness. */
export const AMAZON_REVIEWS_2023_SNAPSHOT_DATE = "2023-09-01";
export const AMAZON_REVIEWS_2023_PRICE_TEXT = "Listed price as of 2023 (Amazon Reviews 2023 dataset snapshot)";

/**
 * Maps one joined (review, meta) row to a RetailRow for lib/datasets/stageRetailRows.ts,
 * applying the strict create-eligibility gate (positive USD price and a real image) before
 * ever emitting a `create` block. A row whose listing fails the gate is still skipped
 * entirely (no review staged either), since a review can't usefully attach to a product
 * that was never allowed to exist; this mirrors scripts/import-walmart-promptcloud.ts's
 * isFirstForProduct pattern via the caller tracking which parent_asins have already failed.
 */
export function mapAmazonRowToRetailRow(
  joined: JoinedAmazonRow,
  rowIndex: number,
  category: string,
  isFirstForListing: boolean,
  /** Site CategoryId to use instead of AMAZON_CATEGORY_MAP's, for sources that route one
   * Amazon category into several site categories (lib/datasets/amazonCurated.ts). */
  siteCategoryOverride?: string,
): AmazonRowMappingResult {
  const mappedCategory = siteCategoryOverride ?? AMAZON_CATEGORY_MAP[category];
  if (!mappedCategory) return { row: null, skipReason: "unmapped_category" };

  const text = joined.review.text?.trim();
  if (!text) return { row: null, skipReason: "empty_text" };

  const priceAmountCents = parsePrice(joined.meta.price);
  const images = (joined.meta.images ?? [])
    .map((img) => img.large ?? img.hi_res ?? img.thumb)
    .filter((url): url is string => Boolean(url))
    .map((url) => ({ url }));

  // Checked on every row for this listing, not just the first: the gate's inputs
  // (price/images) come from the meta row, which is identical for every review on the same
  // parent_asin, so re-checking is cheap and guarantees row 2..N of a gate-failed listing
  // are skipped too, instead of being staged with no product to ever attach to.
  const gate = evaluateStrictCreateEligibility({
    priceAmountCents,
    priceCurrency: priceAmountCents != null ? "USD" : null,
    images,
  });
  if (!gate.eligible) {
    return { row: null, skipReason: gate.reason };
  }

  const externalReviewId = `${joined.review.parent_asin}:${joined.review.asin ?? rowIndex}:${joined.review.timestamp ?? rowIndex}`;

  const row: RetailRow = {
    rowIndex,
    externalReviewId,
    text,
    rating: joined.review.rating,
    ratingScale: 5,
    date: joined.review.timestamp ? new Date(joined.review.timestamp).toISOString() : undefined,
    asin: joined.review.asin,
    sourceName: "Amazon",
    identifierType: "asin",
    identifierValue: joined.review.parent_asin,
    verifiedPurchase: joined.review.verified_purchase,
    helpfulVotes: joined.review.helpful_vote,
    create: isFirstForListing
      ? {
          identifierType: "asin",
          identifierValue: joined.review.parent_asin,
          name: joined.meta.title ?? "Untitled product",
          brand: joined.meta.store ?? "Not stated",
          category: mappedCategory,
          // Amazon's own breadcrumb path, most-specific element last. Real coverage varies
          // by category (confirmed live: ~90-96% for Electronics/Video_Games, ~0% for
          // All_Beauty/Amazon_Fashion in a 300-row sample); left undefined when absent,
          // never guessed.
          subcategory: joined.meta.categories?.length ? joined.meta.categories[joined.meta.categories.length - 1] : undefined,
          summary: joined.meta.title ?? "Untitled product",
          priceAmountCents: priceAmountCents ?? undefined,
          priceCurrency: priceAmountCents != null ? "USD" : undefined,
          priceText: priceAmountCents != null ? AMAZON_REVIEWS_2023_PRICE_TEXT : undefined,
          priceObservedAt: priceAmountCents != null ? AMAZON_REVIEWS_2023_SNAPSHOT_DATE : undefined,
          availabilityCountry: "US",
          retailerRatingAverage: joined.meta.average_rating,
          retailerRatingCount: joined.meta.rating_number,
          retailerRatingSource: "Amazon",
          images,
        }
      : undefined,
  };

  return { row };
}
