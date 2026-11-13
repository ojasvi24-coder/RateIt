import type { AmazonMetaRow, AmazonReviewRow, JoinedAmazonRow } from "@/lib/datasets/amazonReviews2023";

/**
 * Curated Amazon Reviews 2023 snapshot: a small, committed subset of McAuley-Lab's dataset
 * (same source and license position as lib/datasets/amazonReviews2023.ts, see DECISIONS.md)
 * picked so every product has a USD price, at least one real photo, and enough real text
 * reviews (MIN_CURATED_REVIEWS) for the per-product AI summary to have something to read.
 *
 * Built by scripts/build-amazon-curated.ts (streams the remote files, writes
 * data/curated/amazon-2023/*.jsonl.gz), loaded by scripts/import-amazon-curated.ts (stages
 * and publishes through the same pipeline as every other dataset). This file holds only the
 * pure pieces both scripts share: routing, candidate checks, and selection.
 */

export const MIN_CURATED_REVIEWS = 5;
/** Shorter reviews rarely say anything an AI summary or the matcher can use. */
export const MIN_REVIEW_CHARS = 60;
export const MAX_REVIEW_CHARS = 2000;
export const MAX_IMAGES_PER_PRODUCT = 4;

/** One source Amazon category and the site categories its products can land in. */
export interface CuratedSourcePlan {
  amazonCategory: string;
  route: (crumbs: string[]) => string | null;
}

const has = (crumbs: string[], value: string) => crumbs.includes(value);

/** Real breadcrumb values, checked live against meta rows before writing these rules. */
export const CURATED_SOURCE_PLANS: CuratedSourcePlan[] = [
  {
    amazonCategory: "Electronics",
    route: (c) => (has(c, "Headphones & Earbuds") ? "headphones" : "electronics"),
  },
  {
    amazonCategory: "Clothing_Shoes_and_Jewelry",
    route: (c) => (has(c, "Shoes") && has(c, "Running") ? "running_shoes" : "clothing_accessories"),
  },
  { amazonCategory: "Home_and_Kitchen", route: () => "home_kitchen" },
  { amazonCategory: "Beauty_and_Personal_Care", route: () => "beauty_personal_care" },
  { amazonCategory: "Sports_and_Outdoors", route: () => "sports_fitness_outdoor" },
  { amazonCategory: "Video_Games", route: () => "gaming_toys_hobbies" },
  { amazonCategory: "Toys_and_Games", route: () => "gaming_toys_hobbies" },
  { amazonCategory: "Tools_and_Home_Improvement", route: () => "tools_automotive_pet" },
  { amazonCategory: "Automotive", route: () => "tools_automotive_pet" },
  { amazonCategory: "Pet_Supplies", route: () => "tools_automotive_pet" },
];

/** Trimmed meta row: only the fields the importer actually reads. */
export interface CuratedMeta {
  parent_asin: string;
  title: string;
  store?: string;
  price: number;
  average_rating?: number;
  rating_number?: number;
  categories: string[];
  images: { large: string }[];
}

export interface CuratedReview {
  rating?: number;
  text: string;
  asin?: string;
  parent_asin: string;
  timestamp?: number;
  helpful_vote?: number;
  verified_purchase?: boolean;
}

/** One line of a data/curated/amazon-2023/<siteCategory>.jsonl.gz file. */
export interface CuratedProduct {
  siteCategory: string;
  amazonCategory: string;
  meta: CuratedMeta;
  reviews: CuratedReview[];
}

export function parseUsdPrice(price: AmazonMetaRow["price"]): number | null {
  if (typeof price === "number") return price > 0 ? price : null;
  if (typeof price !== "string") return null;
  const parsed = Number.parseFloat(price.replace(/[^0-9.]/g, ""));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/**
 * Returns a trimmed meta row when the listing can become a customer-facing product (real
 * title, positive price, at least one real https image, popular enough to plausibly carry
 * MIN_CURATED_REVIEWS text reviews in the streamed review prefix), else null.
 */
export function toCandidateMeta(row: AmazonMetaRow, minRatingCount: number): CuratedMeta | null {
  const title = row.title?.trim();
  if (!row.parent_asin || !title) return null;
  if ((row.rating_number ?? 0) < minRatingCount) return null;
  const price = parseUsdPrice(row.price);
  if (price == null) return null;
  const images = (row.images ?? [])
    .map((img) => img.large ?? img.hi_res ?? img.thumb)
    .filter((url): url is string => typeof url === "string" && /^https:\/\//.test(url))
    .slice(0, MAX_IMAGES_PER_PRODUCT)
    .map((large) => ({ large }));
  if (images.length === 0) return null;
  return {
    parent_asin: row.parent_asin,
    title,
    store: row.store?.trim() || undefined,
    price,
    average_rating: row.average_rating,
    rating_number: row.rating_number,
    categories: row.categories ?? [],
    images,
  };
}

/** Amazon review text carries literal <br /> tags; turn them into newlines, trim, cap. */
export function cleanReviewText(text: string | undefined): string {
  if (!text) return "";
  return text
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, MAX_REVIEW_CHARS);
}

export function toCuratedReview(row: AmazonReviewRow): CuratedReview | null {
  const text = cleanReviewText(row.text);
  if (text.length < MIN_REVIEW_CHARS) return null;
  return {
    rating: row.rating,
    text,
    asin: row.asin,
    parent_asin: row.parent_asin,
    timestamp: row.timestamp,
    helpful_vote: row.helpful_vote,
    verified_purchase: row.verified_purchase,
  };
}

/** Most helpful first, then verified, then longer (more specific) text. */
export function pickReviews(reviews: CuratedReview[], max: number): CuratedReview[] {
  return [...reviews]
    .sort(
      (a, b) =>
        (b.helpful_vote ?? 0) - (a.helpful_vote ?? 0) ||
        Number(b.verified_purchase ?? false) - Number(a.verified_purchase ?? false) ||
        b.text.length - a.text.length,
    )
    .slice(0, max);
}

/** Most specific breadcrumb element, used to keep one leaf type from filling a category. */
export function leafOf(meta: CuratedMeta): string {
  return meta.categories[meta.categories.length - 1] ?? "(none)";
}

/**
 * Picks up to `target` products with at least MIN_CURATED_REVIEWS reviews, most-reviewed
 * first, with at most `perLeafCap` per breadcrumb leaf so one product type (e.g. phone
 * cases) can't crowd out the rest. If the cap leaves room unfilled, a second pass fills it
 * from what the cap skipped, still most-reviewed first.
 */
export function selectProducts(candidates: CuratedProduct[], target: number, perLeafCap: number): CuratedProduct[] {
  const eligible = candidates
    .filter((p) => p.reviews.length >= MIN_CURATED_REVIEWS)
    .sort((a, b) => b.reviews.length - a.reviews.length || (b.meta.rating_number ?? 0) - (a.meta.rating_number ?? 0));
  const picked: CuratedProduct[] = [];
  const skipped: CuratedProduct[] = [];
  const perLeaf = new Map<string, number>();
  for (const product of eligible) {
    if (picked.length >= target) break;
    const leaf = leafOf(product.meta);
    const count = perLeaf.get(leaf) ?? 0;
    if (count >= perLeafCap) {
      skipped.push(product);
      continue;
    }
    perLeaf.set(leaf, count + 1);
    picked.push(product);
  }
  for (const product of skipped) {
    if (picked.length >= target) break;
    picked.push(product);
  }
  return picked;
}

/** Back to the shape lib/datasets/amazonReviews2023.ts's mapper already understands. */
export function toJoinedRows(product: CuratedProduct): JoinedAmazonRow[] {
  const meta: AmazonMetaRow = {
    parent_asin: product.meta.parent_asin,
    title: product.meta.title,
    store: product.meta.store,
    price: product.meta.price,
    average_rating: product.meta.average_rating,
    rating_number: product.meta.rating_number,
    categories: product.meta.categories,
    images: product.meta.images,
  };
  return product.reviews.map((review) => ({ review, meta }));
}
