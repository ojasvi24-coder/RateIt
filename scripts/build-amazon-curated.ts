import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import path from "path";
import { gzipSync } from "zlib";
import { streamGzipJsonl, type AmazonMetaRow, type AmazonReviewRow } from "../lib/datasets/amazonReviews2023";
import {
  CURATED_SOURCE_PLANS,
  MIN_CURATED_REVIEWS,
  pickReviews,
  selectProducts,
  toCandidateMeta,
  toCuratedReview,
  type CuratedMeta,
  type CuratedProduct,
  type CuratedReview,
} from "../lib/datasets/amazonCurated";

/**
 * Builds the committed curated snapshot in data/curated/amazon-2023/ from McAuley-Lab's
 * Amazon Reviews 2023 (amazon.com, so U.S. listings with USD prices). Streams a bounded
 * prefix of each category's meta and review files (never a full download: these are 1-8 GB
 * each), keeps listings with a price, a real photo, and enough ratings, collects their text
 * reviews, then picks the best-covered products per site category. Network only; never
 * touches the database. Load the result with scripts/import-amazon-curated.ts.
 *
 * Usage:
 *   npx tsx scripts/build-amazon-curated.ts [--per-category 150] [--reviews-per-product 15]
 *     [--meta-rows 600000] [--review-rows 3000000] [--min-rating-count 200] [--only Electronics]
 */

const BASE_URL = "https://mcauleylab.ucsd.edu/public_datasets/data/amazon_2023/raw";
const OUT_DIR = path.join(process.cwd(), "data", "curated", "amazon-2023");
/** Per site category, only the most-rated candidates get review buckets: bounds memory. */
const MAX_CANDIDATES_PER_SITE_CATEGORY = 3000;
const PER_LEAF_CAP_DIVISOR = 8;

function flag(name: string, fallback: number): number {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? Number(process.argv[i + 1]) : fallback;
}
function stringFlag(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const perCategory = flag("per-category", 150);
const reviewsPerProduct = flag("reviews-per-product", 15);
const metaRows = flag("meta-rows", 600_000);
const reviewRows = flag("review-rows", 3_000_000);
const minRatingCount = flag("min-rating-count", 200);
const only = stringFlag("only");
const bucketCap = reviewsPerProduct * 2;

interface Candidate {
  siteCategory: string;
  meta: CuratedMeta;
  reviews: CuratedReview[];
}

/** Final pool per site category, across every Amazon category that feeds it. */
const pools = new Map<string, CuratedProduct[]>();
const seenAsins = new Set<string>();

async function processAmazonCategory(amazonCategory: string, route: (crumbs: string[]) => string | null) {
  const started = Date.now();
  const bySite = new Map<string, Candidate[]>();
  let metaScanned = 0;
  for await (const row of streamGzipJsonl<AmazonMetaRow>(`${BASE_URL}/meta_categories/meta_${amazonCategory}.jsonl.gz`, {
    rowLimit: metaRows,
  })) {
    metaScanned++;
    const meta = toCandidateMeta(row, minRatingCount);
    if (!meta || seenAsins.has(meta.parent_asin)) continue;
    const site = route(meta.categories);
    if (!site) continue;
    const list = bySite.get(site) ?? [];
    list.push({ siteCategory: site, meta, reviews: [] });
    bySite.set(site, list);
  }

  const candidates = new Map<string, Candidate>();
  for (const [site, list] of bySite) {
    list.sort((a, b) => (b.meta.rating_number ?? 0) - (a.meta.rating_number ?? 0));
    for (const c of list.slice(0, MAX_CANDIDATES_PER_SITE_CATEGORY)) candidates.set(c.meta.parent_asin, c);
    console.error(`  ${amazonCategory} -> ${site}: ${list.length} candidates (kept ${Math.min(list.length, MAX_CANDIDATES_PER_SITE_CATEGORY)})`);
  }

  let reviewsScanned = 0;
  for await (const row of streamGzipJsonl<AmazonReviewRow>(`${BASE_URL}/review_categories/${amazonCategory}.jsonl.gz`, {
    rowLimit: reviewRows,
  })) {
    reviewsScanned++;
    const candidate = candidates.get(row.parent_asin);
    if (!candidate || candidate.reviews.length >= bucketCap) continue;
    const curated = toCuratedReview(row);
    if (curated) candidate.reviews.push(curated);
  }

  let kept = 0;
  for (const c of candidates.values()) {
    if (c.reviews.length < MIN_CURATED_REVIEWS) continue;
    const pool = pools.get(c.siteCategory) ?? [];
    pool.push({ siteCategory: c.siteCategory, amazonCategory, meta: c.meta, reviews: pickReviews(c.reviews, reviewsPerProduct) });
    pools.set(c.siteCategory, pool);
    seenAsins.add(c.meta.parent_asin);
    kept++;
  }
  console.error(
    `${amazonCategory}: ${metaScanned} meta rows, ${reviewsScanned} review rows, ${kept} products with ` +
      `>= ${MIN_CURATED_REVIEWS} reviews (${Math.round((Date.now() - started) / 1000)}s)`,
  );
}

async function main(): Promise<void> {
  const plans = only ? CURATED_SOURCE_PLANS.filter((p) => p.amazonCategory === only) : CURATED_SOURCE_PLANS;
  if (plans.length === 0) throw new Error(`Unknown --only value "${only}"`);
  for (const plan of plans) await processAmazonCategory(plan.amazonCategory, plan.route);

  mkdirSync(OUT_DIR, { recursive: true });
  // Merged with any existing manifest so an --only rerun keeps the other categories' entries.
  const manifestPath = path.join(OUT_DIR, "manifest.json");
  const manifest: Record<string, { products: number; reviews: number; bytes: number }> = existsSync(manifestPath)
    ? JSON.parse(readFileSync(manifestPath, "utf-8")).categories
    : {};
  for (const [site, pool] of [...pools].sort(([a], [b]) => a.localeCompare(b))) {
    const picked = selectProducts(pool, perCategory, Math.max(1, Math.ceil(perCategory / PER_LEAF_CAP_DIVISOR)));
    const body = gzipSync(picked.map((p) => JSON.stringify(p)).join("\n") + "\n");
    writeFileSync(path.join(OUT_DIR, `${site}.jsonl.gz`), body);
    const reviews = picked.reduce((n, p) => n + p.reviews.length, 0);
    manifest[site] = { products: picked.length, reviews, bytes: body.length };
    console.error(`wrote ${site}: ${picked.length} products, ${reviews} reviews, ${(body.length / 1024).toFixed(0)} KB`);
  }
  writeFileSync(
    manifestPath,
    JSON.stringify(
      {
        source: "McAuley-Lab Amazon Reviews 2023 (amazon.com)",
        builtAt: new Date().toISOString().slice(0, 10),
        params: { perCategory, reviewsPerProduct, metaRows, reviewRows, minRatingCount, minReviews: MIN_CURATED_REVIEWS },
        categories: manifest,
      },
      null,
      2,
    ) + "\n",
  );
}

main().catch((error) => {
  console.error(error instanceof Error ? (error.stack ?? error.message) : error);
  process.exitCode = 1;
});
