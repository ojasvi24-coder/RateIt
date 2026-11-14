import { createReadStream, createWriteStream, existsSync, mkdirSync, statSync } from "node:fs";
import path from "node:path";
import { createGunzip } from "node:zlib";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { whyInsubstantial, normalizeForDistinct, type InsubstantialReason } from "@/lib/catalog/reviewSubstance";
import type { AmazonMetaRow, AmazonReviewRow } from "@/lib/datasets/amazonReviews2023";

/**
 * Building blocks for enriching products we ALREADY have from Amazon Reviews 2023
 * (McAuley-Lab, amazon-reviews-2023.github.io), as opposed to lib/datasets/amazonReviews2023.ts,
 * which creates new products. Everything here is pure or file-based so it can be tested
 * without a database; scripts/enrich-from-amazon-2023.ts does the database work.
 *
 * Matching rule, deliberately strict:
 *  - A product matches only through an ASIN we already hold for it (a ProductIdentifier of
 *    type "asin"), never through a fuzzy name match.
 *  - If that ASIN is a review row's parent_asin, every review under that parent counts.
 *  - If it is only a review row's own (child) asin, just the reviews for exactly that asin
 *    count, because sibling variants can differ in model, generation or bundle.
 *  - Price and image repair from the dataset's metadata additionally requires the metadata
 *    title to agree with our product name (same model numbers, enough shared words).
 */

const BASE_URL = "https://mcauleylab.ucsd.edu/public_datasets/data/amazon_2023/raw";

export function reviewFileUrl(category: string): string {
  return `${BASE_URL}/review_categories/${category}.jsonl.gz`;
}
export function metaFileUrl(category: string): string {
  return `${BASE_URL}/meta_categories/meta_${category}.jsonl.gz`;
}

/** Which of our product categories each Amazon 2023 category file can match. Headphones
 * are filed under Electronics on Amazon. */
export const AMAZON_FILE_TO_PRODUCT_CATEGORIES: Record<string, string[]> = {
  Electronics: ["electronics", "headphones"],
  Video_Games: ["gaming_toys_hobbies"],
  All_Beauty: ["beauty_personal_care"],
  Amazon_Fashion: ["clothing_accessories"],
  Home_and_Kitchen: ["home_kitchen"],
};

const ASIN_PATTERN = /^[A-Z0-9]{10}$/;
export function isPlausibleAsin(value: string): boolean {
  return ASIN_PATTERN.test(value);
}

// ---------------------------------------------------------------------------------------
// Downloading and streaming
// ---------------------------------------------------------------------------------------

/**
 * Downloads a file to disk, resuming from whatever is already there. The dataset server
 * supports byte ranges, and a gzip stream cannot be resumed mid-way, so a multi-gigabyte
 * download is safest as a resumable file on disk, then streamed from there. Returns the
 * local path. Skips the download when the file is already complete.
 */
export async function ensureDownloaded(
  url: string,
  destination: string,
  log: (message: string) => void = () => {},
): Promise<string> {
  mkdirSync(path.dirname(destination), { recursive: true });
  const head = await fetch(url, { method: "HEAD" });
  if (!head.ok) throw new Error(`HEAD ${url} failed: ${head.status}`);
  const total = Number(head.headers.get("content-length"));
  if (!Number.isFinite(total) || total <= 0) throw new Error(`No content-length for ${url}`);

  for (let attempt = 1; attempt <= 20; attempt++) {
    const have = existsSync(destination) ? statSync(destination).size : 0;
    if (have === total) return destination;
    if (have > total) throw new Error(`${destination} is larger than the remote file; delete it and retry.`);
    log(`downloading ${path.basename(destination)}: ${have}/${total} bytes (attempt ${attempt})`);
    try {
      const res = await fetch(url, { headers: have > 0 ? { Range: `bytes=${have}-` } : {} });
      if (!res.body || (have > 0 && res.status !== 206) || (have === 0 && !res.ok)) {
        throw new Error(`unexpected response ${res.status}`);
      }
      await pipeline(Readable.fromWeb(res.body as never), createWriteStream(destination, { flags: have > 0 ? "a" : "w" }));
    } catch (error) {
      log(`download interrupted: ${error instanceof Error ? error.message : String(error)}`);
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
  const finalSize = existsSync(destination) ? statSync(destination).size : 0;
  if (finalSize !== total) throw new Error(`Could not finish downloading ${url} (${finalSize}/${total} bytes).`);
  return destination;
}

export interface LineStreamOptions {
  /** Stop after this many lines. */
  maxLines?: number;
  /** Treat an unexpected end of the gzip stream as a normal end. Only for sampling a file
   * that is still downloading; a real run needs the complete file. */
  allowTruncated?: boolean;
}

/** Streams a local .jsonl.gz file line by line without loading it into memory. */
export async function* streamGzipLines(file: string, options: LineStreamOptions = {}): AsyncGenerator<string> {
  const source = createReadStream(file);
  const gunzip = createGunzip();
  source.on("error", (err) => gunzip.destroy(err));
  source.pipe(gunzip);
  const rl = createInterface({ input: gunzip, crlfDelay: Infinity });
  let count = 0;
  try {
    for await (const line of rl) {
      if (!line) continue;
      yield line;
      count++;
      if (options.maxLines !== undefined && count >= options.maxLines) return;
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (options.allowTruncated && /unexpected end of file/i.test(message)) return;
    throw error;
  } finally {
    rl.close();
    gunzip.destroy();
    source.destroy();
  }
}

const PARENT_ASIN_FIELD = /"parent_asin": "([A-Z0-9]{10})"/;
const CHILD_ASIN_FIELD = /"asin": "([A-Z0-9]{10})"/;

/** Cheap pre-parse extraction so a 6 GB file can be scanned without JSON.parse on every
 * line. Review text is JSON-escaped, so these exact patterns can only match the real keys. */
export function peekAsins(line: string): { parentAsin: string | null; asin: string | null } {
  return {
    parentAsin: PARENT_ASIN_FIELD.exec(line)?.[1] ?? null,
    asin: CHILD_ASIN_FIELD.exec(line)?.[1] ?? null,
  };
}

// ---------------------------------------------------------------------------------------
// Matching
// ---------------------------------------------------------------------------------------

export interface TargetProduct {
  productId: string;
  slug: string;
  name: string;
  category: string;
  /** The asin identifier we already hold for this product. */
  identifier: string;
}

export type MatchMode = "parent" | "exact_variant";

export interface ReviewMatch {
  target: TargetProduct;
  mode: MatchMode;
  /** True when the review's parent matched one product and its own asin matched a
   * different one; the exact-variant product wins and this is reported. */
  ambiguous: boolean;
}

/**
 * Decides which of our products (if any) one review row belongs to.
 * `targets` maps each asin identifier we hold to its product.
 */
export function matchReview(
  row: { parentAsin: string; asin: string | null },
  targets: Map<string, TargetProduct>,
): ReviewMatch | null {
  const byParent = targets.get(row.parentAsin);
  const byOwnAsin = row.asin && row.asin !== row.parentAsin ? targets.get(row.asin) : undefined;

  if (byOwnAsin) {
    return {
      target: byOwnAsin,
      mode: "exact_variant",
      ambiguous: Boolean(byParent && byParent.productId !== byOwnAsin.productId),
    };
  }
  if (byParent) return { target: byParent, mode: "parent", ambiguous: false };
  return null;
}

// ---------------------------------------------------------------------------------------
// Variant / title agreement
// ---------------------------------------------------------------------------------------

const STOP_WORDS = new Set([
  "the", "a", "an", "and", "or", "for", "with", "of", "in", "to", "by", "on", "new", "pack", "set", "black", "white",
  "silver", "blue", "red", "gray", "grey", "gold", "green", "pink", "rose",
]);

function titleTokens(title: string): string[] {
  return normalizeForDistinct(title)
    .split(" ")
    .filter((t) => t && !STOP_WORDS.has(t));
}

/** Tokens that identify a specific model or generation: letters mixed with digits (such as
 * "wh1000xm4"), a bare number of three or more digits (such as "8920"), or an ordinal like
 * "3rd". A model token on our side that is missing from their title means a different
 * product even if every other word matches. */
function modelTokens(tokens: string[]): Set<string> {
  const out = new Set<string>();
  for (const t of tokens) {
    if (/^(?=.*\d)(?=.*[a-z])[a-z0-9]{3,}$/.test(t)) out.add(t);
    else if (/^\d{3,}$/.test(t)) out.add(t);
    else if (/^\d+(st|nd|rd|th)$/.test(t)) out.add(t);
  }
  return out;
}

export interface TitleAgreement {
  compatible: boolean;
  reason?: "model_number_mismatch" | "low_word_overlap" | "missing_title";
  jaccard?: number;
}

/**
 * True when our product name and the dataset's title plausibly describe the same item:
 * every model/generation token in our name appears in theirs, and the words overlap
 * enough. Errs toward "not compatible": a skipped repair is safe, a wrong
 * price or photo is not.
 */
export function titlesAgree(ourName: string, theirTitle: string | null | undefined): TitleAgreement {
  if (!theirTitle || !ourName) return { compatible: false, reason: "missing_title" };
  const a = titleTokens(ourName);
  const b = titleTokens(theirTitle);
  // One direction on purpose: our title may omit a long retailer SKU the dataset adds, but
  // every model number we do state must appear in theirs.
  for (const m of modelTokens(a)) if (!b.includes(m)) return { compatible: false, reason: "model_number_mismatch" };

  const setA = new Set(a);
  const setB = new Set(b);
  let intersection = 0;
  for (const t of setA) if (setB.has(t)) intersection++;
  const union = setA.size + setB.size - intersection;
  const jaccard = union === 0 ? 0 : intersection / union;
  // Titles differ in length a lot (marketing suffixes), so also accept strong containment of
  // the shorter title in the longer one.
  const containment = intersection / Math.max(1, Math.min(setA.size, setB.size));
  if (jaccard >= 0.5 || (containment >= 0.8 && Math.min(setA.size, setB.size) >= 3)) return { compatible: true, jaccard };
  return { compatible: false, reason: "low_word_overlap", jaccard };
}

// ---------------------------------------------------------------------------------------
// Metadata
// ---------------------------------------------------------------------------------------

export function parseMetaPriceCents(price: AmazonMetaRow["price"]): number | null {
  if (typeof price === "number") return price > 0 ? Math.round(price * 100) : null;
  if (typeof price === "string") {
    const parsed = Number.parseFloat(price.replace(/[^0-9.]/g, ""));
    return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 100) : null;
  }
  return null;
}

export function metaImageUrls(meta: AmazonMetaRow): string[] {
  const urls: string[] = [];
  for (const img of meta.images ?? []) {
    const url = img.large ?? img.hi_res ?? img.thumb;
    if (url && /^https?:\/\//.test(url) && !urls.includes(url)) urls.push(url);
  }
  return urls;
}

// ---------------------------------------------------------------------------------------
// Review selection
// ---------------------------------------------------------------------------------------

export interface CandidateReview {
  row: AmazonReviewRow;
  /** Higher is better evidence. Computed by the caller from review quality signals. */
  score: number;
  normalized: string;
}

export type ReviewRejection = InsubstantialReason | "duplicate_text" | "empty_text";

export function classifyReviewText(text: string | undefined): InsubstantialReason | null {
  return whyInsubstantial(text);
}

/**
 * Keeps the best `capacity` candidates for one product, deduplicated by normalized text.
 * Streaming-friendly: call add() per review, read result() at the end.
 */
export class TopReviews {
  private readonly items: CandidateReview[] = [];
  private readonly seen: Set<string>;

  constructor(
    private readonly capacity: number,
    existingNormalizedTexts: Iterable<string> = [],
  ) {
    this.seen = new Set(existingNormalizedTexts);
  }

  /** Returns "duplicate_text" if this text is already on file or already selected. */
  add(candidate: CandidateReview): "added" | "duplicate_text" | "below_cutoff" {
    if (this.seen.has(candidate.normalized)) return "duplicate_text";
    if (this.capacity <= 0) return "below_cutoff";
    if (this.items.length >= this.capacity && candidate.score <= this.items[this.items.length - 1].score) {
      return "below_cutoff";
    }
    this.seen.add(candidate.normalized);
    // Insert keeping descending score order; ties keep first-seen first for determinism.
    let index = this.items.length;
    while (index > 0 && this.items[index - 1].score < candidate.score) index--;
    this.items.splice(index, 0, candidate);
    if (this.items.length > this.capacity) {
      const dropped = this.items.pop()!;
      this.seen.delete(dropped.normalized);
    }
    return "added";
  }

  result(): CandidateReview[] {
    return [...this.items];
  }
}

// ---------------------------------------------------------------------------------------
// Specs from the dataset's own metadata
// ---------------------------------------------------------------------------------------

/** Detail keys that are bookkeeping or marketing, not a spec a shopper compares on. */
const NON_SPEC_KEYS = /^(asin|best sellers rank|customer reviews|date first available|is discontinued by manufacturer|department|manufacturer|item model number|product dimensions|item weight|package dimensions|shipping weight)$/i;
/** Keys that are real, comparable specs and worth keeping even though some look like the above. */
const ALWAYS_SPEC_KEYS = /^(item model number|item weight|product dimensions|batteries|battery average life|screen size|display size|resolution|connectivity technology|wireless communication technology|memory storage capacity|hard disk size|ram|processor|operating system|color|material|compatible devices|special feature|special features|model name|number of items)/i;

export function metaSpecs(meta: AmazonMetaRow, maxSpecs = 8): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [rawKey, rawValue] of Object.entries(meta.details ?? {})) {
    const key = rawKey.trim();
    const value = typeof rawValue === "string" ? rawValue.replace(/\s+/g, " ").trim() : "";
    if (!key || !value || value.length > 80 || key.length > 40) continue;
    if (NON_SPEC_KEYS.test(key) && !ALWAYS_SPEC_KEYS.test(key)) continue;
    if (/^(true|false|n\/a|none|unknown)$/i.test(value)) continue;
    out[key] = value;
    if (Object.keys(out).length >= maxSpecs) break;
  }
  return out;
}

// ---------------------------------------------------------------------------------------
// Amazon Review Data (2018) rows
// ---------------------------------------------------------------------------------------

export const AMAZON_2018_BASE_URL = "https://mcauleylab.ucsd.edu/public_datasets/data/amazon_v2";
export function review2018FileUrl(category: string): string {
  return `${AMAZON_2018_BASE_URL}/categoryFiles/${category}.json.gz`;
}

export interface Amazon2018ReviewRow {
  overall?: number;
  vote?: string;
  verified?: boolean;
  reviewerID?: string;
  asin: string;
  reviewText?: string;
  summary?: string;
  unixReviewTime?: number;
}

/** Maps a 2018-release row into the shape the 2023-release code already uses, so both
 * releases share one selection and staging path. The 2018 release has no parent_asin, so
 * parent_asin is set to the row's own asin: a 2018 row matches a product only when its asin
 * is exactly an asin we hold for that product (exact variant). Timestamps there are in
 * seconds. */
export function normalize2018Row(row: Amazon2018ReviewRow): AmazonReviewRow {
  const votes = row.vote ? Number.parseInt(row.vote.replace(/,/g, ""), 10) : 0;
  return {
    rating: row.overall,
    title: row.summary,
    text: row.reviewText ?? "",
    asin: row.asin,
    parent_asin: row.asin,
    user_id: row.reviewerID,
    timestamp: row.unixReviewTime ? row.unixReviewTime * 1000 : undefined,
    helpful_vote: Number.isFinite(votes) ? votes : 0,
    verified_purchase: row.verified,
  };
}
