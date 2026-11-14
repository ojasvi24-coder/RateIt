import "dotenv/config";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { prisma } from "../lib/db";
import { stageRetailRows, type RetailRow } from "../lib/datasets/stageRetailRows";
import { publishEligibleRecords } from "../lib/datasets/publish";
import { ensureAmazon2023SourceRule } from "../lib/datasets/amazonSourceRules";
import {
  AMAZON_REVIEWS_2023_PRICE_TEXT,
  AMAZON_REVIEWS_2023_SNAPSHOT_DATE,
  type AmazonMetaRow,
  type AmazonReviewRow,
} from "../lib/datasets/amazonReviews2023";
import {
  AMAZON_FILE_TO_PRODUCT_CATEGORIES,
  TopReviews,
  classifyReviewText,
  ensureDownloaded,
  metaFileUrl,
  metaImageUrls,
  metaSpecs,
  parseMetaPriceCents,
  peekAsins,
  reviewFileUrl,
  streamGzipLines,
} from "../lib/datasets/amazonEnrich";
import { normalizeForDistinct } from "../lib/catalog/reviewSubstance";
import { getMinQualifyingReviews } from "../lib/catalog/config";
import { isAllowedImageUrl } from "../lib/imageHosts";
import { looksLikePlaceholderUrl } from "../lib/catalog/imageRules";
import { refreshProductEligibility } from "../lib/catalog/refreshEligibility";
import { computeReviewQualityScore } from "../lib/matching/reviewQuality";
import { extractAttributeMentions } from "../lib/matching/attributeExtraction";
import { getCategoryConfig, isKnownCategory } from "../lib/matching/categories";
import { classifyProductCategory } from "../lib/matching/productCategoryClassifier";
import type { CategoryId } from "../lib/types";

/**
 * Adds NEW listings from Amazon Reviews 2023 for a category that does not have enough
 * comparable products, with complete metadata. A listing is added only if, from the dataset
 * itself, it has all of:
 *   - a positive USD price in the metadata (a historical snapshot, labelled "Listed price");
 *   - a product image on a host the site can render;
 *   - a title and a brand/store;
 *   - at least the catalog's minimum number of DISTINCT, SUBSTANTIVE reviews (counted after
 *     the same filtering and de-duplication the catalog uses);
 *   - an ASIN we do not already hold for any product.
 * Reviews and the listing go through the same staged pipeline as every other importer, so
 * source rules and de-duplication apply, and re-running adds nothing (the ASIN is then held).
 *
 *   npm run catalog:create-amazon -- --category Electronics --dry-run
 *   npm run catalog:create-amazon -- --category Electronics --new-limit 300
 *
 * Options: --category <Electronics|...>   --new-limit N (default 300)
 *          --min-ratings N   skip listings with fewer dataset ratings (default 40)
 *          --pool N          candidate listings kept for the review scan (default 2500)
 *          --max-per-product N   reviews kept per new listing (default 25)
 *          --dry-run  --no-download  --cache-dir <dir>  --scan-limit N
 * Local, non-commercial dev use only; see DECISIONS.md for this dataset's licence position.
 */

const PROVIDER = "amazon_reviews_2023";
const DATASET_ID = "McAuley-Lab/Amazon-Reviews-2023";

function flag(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0) return undefined;
  const next = process.argv[i + 1];
  return next && !next.startsWith("--") ? next : "true";
}
const has = (name: string) => flag(name) !== undefined;

async function withRetry<T>(label: string, fn: () => Promise<T>, attempts = 5): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (error) {
      if (attempt >= attempts) throw error;
      console.error(`  ${label} failed (attempt ${attempt}/${attempts}); retrying`);
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
}

interface Candidate {
  parentAsin: string;
  title: string;
  store: string;
  priceCents: number;
  images: string[];
  categories: string[];
  specs: Record<string, string>;
  averageRating?: number;
  ratingNumber: number;
  productCategory: CategoryId;
  top: TopReviews;
}

async function main(): Promise<void> {
  const category = flag("category") ?? "Electronics";
  const productCategories = AMAZON_FILE_TO_PRODUCT_CATEGORIES[category];
  if (!productCategories) throw new Error(`Unknown --category "${category}".`);
  const dryRun = has("dry-run");
  const newLimit = Number(flag("new-limit") ?? 300);
  const minRatings = Number(flag("min-ratings") ?? 40);
  const poolSize = Number(flag("pool") ?? 2500);
  const maxPerProduct = Number(flag("max-per-product") ?? 25);
  const scanLimit = flag("scan-limit") ? Number(flag("scan-limit")) : undefined;
  const cacheDir = flag("cache-dir") ?? path.join(".cache", "amazon-reviews-2023");
  const minReviews = getMinQualifyingReviews();

  if (!dryRun) await ensureAmazon2023SourceRule();
  const rule = await prisma.sourceRule.findUnique({ where: { provider: PROVIDER } });
  if (!rule || !rule.storageAllowed || !rule.displayAllowed) {
    throw new Error(`SourceRule for "${PROVIDER}" is missing or not storage/display allowed.`);
  }

  const reviewPath = path.join(cacheDir, `${category}.jsonl.gz`);
  const metaPath = path.join(cacheDir, `meta_${category}.jsonl.gz`);
  if (!has("no-download")) {
    await ensureDownloaded(reviewFileUrl(category), reviewPath, (m) => console.error(`  ${m}`));
    await ensureDownloaded(metaFileUrl(category), metaPath, (m) => console.error(`  ${m}`));
  }

  const held = new Set(
    (await prisma.productIdentifier.findMany({ where: { type: "asin" }, select: { value: true } })).map((i) => i.value),
  );
  console.error(`[${category}] ${held.size} ASINs already held (skipped)`);

  // ---- Pass 1: metadata. Keep the best-rated complete listings as the candidate pool. ----
  const pool = new Map<string, Candidate>();
  let metaScanned = 0;
  let metaComplete = 0;
  const skipped: Record<string, number> = { no_price: 0, few_ratings: 0, no_image: 0, no_title_or_brand: 0, already_held: 0 };
  for await (const line of streamGzipLines(metaPath)) {
    metaScanned++;
    if (metaScanned % 500_000 === 0) console.error(`  meta ${(metaScanned / 1e6).toFixed(1)}M lines, ${metaComplete} complete`);
    // Cheap pre-checks on the raw line so most of 1.6M listings are never JSON-parsed.
    if (/"price": (null|"")/.test(line)) {
      skipped.no_price++;
      continue;
    }
    const ratingMatch = /"rating_number": (\d+)/.exec(line);
    if (!ratingMatch || Number(ratingMatch[1]) < minRatings) {
      skipped.few_ratings++;
      continue;
    }
    const { parentAsin } = peekAsins(line);
    if (!parentAsin) continue;
    if (held.has(parentAsin)) {
      skipped.already_held++;
      continue;
    }
    let meta: AmazonMetaRow;
    try {
      meta = JSON.parse(line) as AmazonMetaRow;
    } catch {
      continue;
    }
    const priceCents = parseMetaPriceCents(meta.price);
    if (priceCents === null) {
      skipped.no_price++;
      continue;
    }
    const images = metaImageUrls(meta).filter((u) => isAllowedImageUrl(u) && !looksLikePlaceholderUrl(u)).slice(0, 3);
    if (images.length === 0) {
      skipped.no_image++;
      continue;
    }
    const title = (meta.title ?? "").replace(/\s+/g, " ").trim();
    const store = (meta.store ?? "").trim();
    if (title.length < 8 || !store) {
      skipped.no_title_or_brand++;
      continue;
    }
    metaComplete++;
    const productCategory = ((): CategoryId => {
      const guess = classifyProductCategory(title, productCategories[0] as CategoryId);
      return productCategories.includes(guess) ? guess : (productCategories[0] as CategoryId);
    })();
    pool.set(parentAsin, {
      parentAsin,
      title,
      store,
      priceCents,
      images,
      categories: meta.categories ?? [],
      specs: metaSpecs(meta),
      averageRating: meta.average_rating,
      ratingNumber: Number(ratingMatch[1]),
      productCategory,
      top: new TopReviews(maxPerProduct),
    });
    // Keep the pool bounded by dropping the least-rated listing when it overflows.
    if (pool.size > poolSize * 1.2) {
      const sorted = [...pool.values()].sort((a, b) => b.ratingNumber - a.ratingNumber);
      for (const drop of sorted.slice(poolSize)) pool.delete(drop.parentAsin);
    }
  }
  console.error(`[${category}] meta: ${metaScanned} listings scanned, ${metaComplete} complete, pool ${pool.size}`);

  // ---- Pass 2: reviews for the pool. ----
  let scanned = 0;
  const rejected: Record<string, number> = {};
  for await (const line of streamGzipLines(reviewPath, { maxLines: scanLimit })) {
    scanned++;
    if (scanned % 5_000_000 === 0) console.error(`  scanned ${(scanned / 1e6).toFixed(0)}M review lines`);
    const { parentAsin } = peekAsins(line);
    if (!parentAsin) continue;
    const candidate = pool.get(parentAsin);
    if (!candidate) continue;
    let row: AmazonReviewRow;
    try {
      row = JSON.parse(line) as AmazonReviewRow;
    } catch {
      continue;
    }
    const rejection = classifyReviewText(row.text);
    if (rejection) {
      rejected[rejection] = (rejected[rejection] ?? 0) + 1;
      continue;
    }
    const mentions = isKnownCategory(candidate.productCategory)
      ? extractAttributeMentions(row.text, row.rating, 5, getCategoryConfig(candidate.productCategory)).length
      : 0;
    const score = computeReviewQualityScore({
      text: row.text,
      attributeMentionCount: mentions,
      verifiedPurchase: row.verified_purchase ?? null,
      helpfulVotes: row.helpful_vote ?? null,
      siblingNormalizedTexts: [],
    });
    candidate.top.add({ row, score, normalized: normalizeForDistinct(row.text) });
  }

  const qualifying = [...pool.values()]
    .filter((c) => c.top.result().length >= minReviews)
    .sort((a, b) => b.ratingNumber - a.ratingNumber)
    .slice(0, newLimit);

  const byCategory: Record<string, number> = {};
  for (const c of qualifying) byCategory[c.productCategory] = (byCategory[c.productCategory] ?? 0) + 1;
  const report = {
    category,
    dryRun,
    minReviewsRequired: minReviews,
    metaScanned,
    metaSkipped: skipped,
    poolSize: pool.size,
    reviewLinesScanned: scanned,
    rejectedReviews: rejected,
    candidatesWithEnoughReviews: [...pool.values()].filter((c) => c.top.result().length >= minReviews).length,
    listingsToCreate: qualifying.length,
    listingsByProductCategory: byCategory,
    reviewsToImport: qualifying.reduce((n, c) => n + c.top.result().length, 0),
    staged: 0,
    stageDuplicates: 0,
    reviewsPublished: 0,
    productsCreated: 0,
  };

  if (!dryRun && qualifying.length > 0) {
    const rows: RetailRow[] = [];
    for (const candidate of qualifying) {
      const selected = candidate.top.result();
      selected.forEach(({ row }, index) => {
        rows.push({
          rowIndex: rows.length,
          externalReviewId: `${row.parent_asin}:${row.asin ?? row.parent_asin}:${row.user_id ?? "anon"}:${row.timestamp ?? 0}`,
          text: row.text.trim(),
          rating: row.rating,
          ratingScale: 5,
          date: row.timestamp ? new Date(row.timestamp).toISOString() : undefined,
          asin: row.asin,
          sourceName: "Amazon",
          sourceUrl: `https://www.amazon.com/dp/${row.asin ?? row.parent_asin}`,
          identifierType: "asin",
          identifierValue: candidate.parentAsin,
          verifiedPurchase: row.verified_purchase,
          helpfulVotes: row.helpful_vote,
          create:
            index === 0
              ? {
                  identifierType: "asin",
                  identifierValue: candidate.parentAsin,
                  name: candidate.title,
                  brand: candidate.store,
                  category: candidate.productCategory,
                  subcategory: candidate.categories.length ? candidate.categories[candidate.categories.length - 1] : undefined,
                  summary: candidate.title,
                  priceAmountCents: candidate.priceCents,
                  priceCurrency: "USD",
                  priceText: AMAZON_REVIEWS_2023_PRICE_TEXT,
                  priceObservedAt: AMAZON_REVIEWS_2023_SNAPSHOT_DATE,
                  availabilityCountry: "US",
                  retailerRatingAverage: candidate.averageRating,
                  retailerRatingCount: candidate.ratingNumber,
                  retailerRatingSource: "Amazon",
                  images: candidate.images.map((url) => ({ url })),
                  specs: Object.keys(candidate.specs).length > 0 ? candidate.specs : undefined,
                }
              : undefined,
        });
      });
    }

    const BATCH = 500;
    for (let i = 0; i < rows.length; i += BATCH) {
      const batch = rows.slice(i, i + BATCH);
      const summary = await withRetry("stage batch", () =>
        stageRetailRows({ source: PROVIDER, datasetId: DATASET_ID, config: `${category}:new-listings`, rows: batch }),
      );
      report.staged += summary.staged;
      report.stageDuplicates += summary.duplicate;
    }
    for (;;) {
      const published = await withRetry("publish", () => publishEligibleRecords(PROVIDER, { limit: 2000 }));
      if (published.blocked) throw new Error(published.blockedReason);
      report.reviewsPublished += published.published;
      if (published.published + published.alreadyPublished === 0 || published.considered < 2000) break;
    }
    const created = await prisma.productIdentifier.findMany({
      where: { type: "asin", value: { in: qualifying.map((c) => c.parentAsin) } },
      select: { productId: true },
    });
    report.productsCreated = created.length;
    await withRetry("eligibility refresh", () => refreshProductEligibility({ productIds: created.map((c) => c.productId) }));
  }

  const output = JSON.stringify(report, null, 2);
  console.log(output);
  mkdirSync(path.join(".cache", "audit"), { recursive: true });
  writeFileSync(
    path.join(".cache", "audit", `create-${category}-${dryRun ? "dry-" : ""}${new Date().toISOString().replace(/[:.]/g, "-")}.json`),
    output,
  );
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? (error.stack ?? error.message) : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
