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
  metaSpecs,
  normalize2018Row,
  review2018FileUrl,
  isPlausibleAsin,
  matchReview,
  metaFileUrl,
  metaImageUrls,
  parseMetaPriceCents,
  peekAsins,
  reviewFileUrl,
  streamGzipLines,
  titlesAgree,
  type TargetProduct,
} from "../lib/datasets/amazonEnrich";
import { normalizeForDistinct } from "../lib/catalog/reviewSubstance";
import { isUsableImage } from "../lib/catalog/imageRules";
import { isAllowedImageUrl } from "../lib/imageHosts";
import { refreshProductEligibility } from "../lib/catalog/refreshEligibility";
import { computeReviewQualityScore } from "../lib/matching/reviewQuality";
import { extractAttributeMentions } from "../lib/matching/attributeExtraction";
import { getCategoryConfig, isKnownCategory } from "../lib/matching/categories";

/**
 * Enriches products we already have from Amazon Reviews 2023 (McAuley-Lab). It does not
 * create products. For each product that holds an ASIN identifier and is verified U.S.,
 * it:
 *   1. finds that product's reviews in the dataset (parent_asin match, or exact-variant
 *      match when we only hold a child asin) and keeps the best substantive, distinct ones;
 *   2. fills a missing price or image from the dataset's own metadata, only when the
 *      metadata title agrees with our product name (same model numbers, enough shared words);
 *   3. recomputes each product's qualifying review count so the shared eligibility gate
 *      (lib/matching/eligibility.ts) picks up the result.
 *
 * Reviews go through the same staged pipeline as every other dataset importer
 * (stageRetailRows, then publishEligibleRecords), so source rules, dedupe by external id
 * and by content hash all apply. Safe to re-run: each product is topped up to
 * --max-per-product reviews from this source and no further, and a review already on file
 * (same source id, same content hash, or same normalized text from any source) is skipped.
 *
 * Local, non-commercial dev use only; see DECISIONS.md for this dataset's licence position.
 *
 *   npm run catalog:enrich-amazon -- --category Electronics --max-products 40 --dry-run
 *   npm run catalog:enrich-amazon -- --category Electronics --max-products 40
 *   npm run catalog:enrich-amazon -- --category Electronics
 *   npm run catalog:enrich-amazon -- --category all
 *
 * Options: --category <Electronics|Video_Games|All_Beauty|Amazon_Fashion|Home_and_Kitchen|all>
 *          --max-products N      sample only the first N matching products (by slug)
 *          --scan-limit N        read only the first N review lines (sampling)
 *          --max-per-product N   reviews kept per product from this source (default 25)
 *          --dry-run             report only, write nothing
 *          --verbose             print every price/image repair decision
 *          --skip-meta           do not repair prices or images
 *          --no-download         use the cached files as they are (no network)
 *          --allow-truncated     accept a partly downloaded cache file (sampling only)
 *          --cache-dir <dir>     default .cache/amazon-reviews-2023
 */

// --release 2018 reads the older Amazon Review Data (2018) instead. Same selection and the
// same staging path, with a different source id. Cross-release duplicates are removed because
// the text of every review already on file for a product (from any source) is checked first.
const releaseFlagIndex = process.argv.indexOf("--release");
const RELEASE: "2018" | "2023" = releaseFlagIndex >= 0 && process.argv[releaseFlagIndex + 1] === "2018" ? "2018" : "2023";
const PROVIDER = RELEASE === "2018" ? "amazon_reviews_2018" : "amazon_reviews_2023";
const DATASET_ID = RELEASE === "2018" ? "McAuley-Lab/Amazon-Review-Data-2018" : "McAuley-Lab/Amazon-Reviews-2023";
const AMAZON_SOURCES = ["amazon_reviews_2023", "amazon_reviews_2018"];
const SKIP_PROGRESS_EVERY = 5_000_000;

/**
 * The review scan can take many minutes with the database idle, and the hosted database
 * sometimes drops a connection ("Server has closed the connection"). Every step that writes
 * is safe to repeat (stage dedupes by external id, publish by source id and content hash,
 * repairs only fill what is still missing), so a failed call is simply retried.
 */
async function withRetry<T>(label: string, fn: () => Promise<T>, attempts = 5): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (error) {
      if (attempt >= attempts) throw error;
      const detail = error instanceof Error ? (error.message.trim().split("\n").pop() ?? error.message) : String(error);
      console.error(`  ${label} failed (attempt ${attempt}/${attempts}): ${detail}; retrying`);
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
}

function flag(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0) return undefined;
  const next = process.argv[i + 1];
  return next && !next.startsWith("--") ? next : "true";
}
const has = (name: string) => flag(name) !== undefined;

interface ProductState extends TargetProduct {
  priceOk: boolean;
  hasUsableImage: boolean;
  hasSpecs: boolean;
  existingAmazonReviews: number;
  top: TopReviews;
  resolvedParent: string | null;
  matchedSubstantive: number;
}

interface CategoryReport {
  category: string;
  dryRun: boolean;
  targetProducts: number;
  skippedProductsNotUsVerified: number;
  reviewLinesScanned: number;
  reviewLinesMatched: number;
  ambiguousVariantReviews: number;
  rejectedReviews: Record<string, number>;
  duplicateTextSkipped: number;
  productsWithNewReviews: number;
  reviewsSelected: number;
  staged: number;
  stageDuplicates: number;
  reviewsPublished: number;
  reviewsAlreadyPublished: number;
  metaFound: number;
  metaTitleMismatch: Record<string, number>;
  pricesFilled: number;
  imagesFilled: number;
  specsFilled: number;
  imageHostNotAllowed: number;
  eligibilityRefreshed: number;
}

async function enrichCategory(category: string): Promise<CategoryReport> {
  const dryRun = has("dry-run");
  const maxPerProduct = Number(flag("max-per-product") ?? 25);
  const maxProducts = flag("max-products") ? Number(flag("max-products")) : undefined;
  const scanLimit = flag("scan-limit") ? Number(flag("scan-limit")) : undefined;
  const cacheDir = flag("cache-dir") ?? path.join(".cache", "amazon-reviews-2023");
  const allowTruncated = has("allow-truncated");
  const productCategories = AMAZON_FILE_TO_PRODUCT_CATEGORIES[category];
  if (!productCategories) {
    throw new Error(`Unknown --category "${category}". Use one of: ${Object.keys(AMAZON_FILE_TO_PRODUCT_CATEGORIES).join(", ")}, all`);
  }

  if (RELEASE === "2023" && !dryRun) await ensureAmazon2023SourceRule();
  if (RELEASE === "2018" && !dryRun) {
    // Same position as the 2023 release (see DECISIONS.md): the 2018 page names no data
    // licence, only "please cite". Local, non-commercial dev use only; flip these three to
    // false before any public or commercial deployment.
    console.warn(
      `Ensuring SourceRule "${PROVIDER}": storage, display and AI processing allowed for LOCAL, NON-COMMERCIAL DEV USE ONLY. ` +
        "The Amazon Review Data (2018) page names no data licence (it asks users to cite Ni, Li and McAuley, EMNLP 2019).",
    );
    await prisma.sourceRule.upsert({
      where: { provider: PROVIDER },
      create: {
        provider: PROVIDER,
        storageAllowed: true,
        displayAllowed: true,
        aiProcessingAllowed: true,
        retentionNote:
          "Local, non-commercial class-project dev import only. No data licence is named for Amazon Review Data (2018); cite Ni, Li, McAuley (EMNLP 2019). Same treatment as amazon_reviews_2023. See DECISIONS.md.",
        refreshNote:
          "Streams categoryFiles/<Category>.json.gz from mcauleylab.ucsd.edu, matched to existing products by exact asin, deduped against every review already on file by normalized text.",
        deletionNote:
          "To remove: set the three SourceRule booleans to false, then delete Review rows where sourceProvider='amazon_reviews_2018'.",
      },
      update: {},
    });
  }
  const rule = await prisma.sourceRule.findUnique({ where: { provider: PROVIDER } });
  if (!rule || !rule.storageAllowed || !rule.displayAllowed) {
    throw new Error(`SourceRule for "${PROVIDER}" is missing or not storage/display allowed. Nothing will be imported.`);
  }

  const report: CategoryReport = {
    category,
    dryRun,
    targetProducts: 0,
    skippedProductsNotUsVerified: 0,
    reviewLinesScanned: 0,
    reviewLinesMatched: 0,
    ambiguousVariantReviews: 0,
    rejectedReviews: {},
    duplicateTextSkipped: 0,
    productsWithNewReviews: 0,
    reviewsSelected: 0,
    staged: 0,
    stageDuplicates: 0,
    reviewsPublished: 0,
    reviewsAlreadyPublished: 0,
    metaFound: 0,
    metaTitleMismatch: {},
    pricesFilled: 0,
    imagesFilled: 0,
    specsFilled: 0,
    imageHostNotAllowed: 0,
    eligibilityRefreshed: 0,
  };

  // ---- 1. Targets: our own published, U.S.-verified products holding an ASIN. ----
  const candidates = await prisma.product.findMany({
    where: {
      category: { in: productCategories },
      dataOrigin: { not: "fictional_seed" },
      identifiers: { some: { type: "asin" } },
    },
    select: {
      id: true,
      slug: true,
      name: true,
      category: true,
      status: true,
      availabilityCountry: true,
      priceCurrency: true,
      priceAmountCents: true,
      specsJson: true,
      identifiers: { where: { type: "asin" }, select: { value: true } },
      images: { select: { url: true, kind: true, broken: true } },
      reviews: { select: { text: true, sourceProvider: true } },
    },
    orderBy: { slug: "asc" },
  });

  // ASINs are marketplace-scoped: an ASIN from amazon.in can be a different item on
  // amazon.com. Only products already verified as U.S. are matched against this U.S. dataset.
  const eligibleCandidates = candidates.filter(
    (p) => p.status === "published" && p.availabilityCountry === "US" && isPlausibleAsin(p.identifiers[0]?.value ?? ""),
  );
  report.skippedProductsNotUsVerified = candidates.length - eligibleCandidates.length;
  const sampled = maxProducts ? eligibleCandidates.slice(0, maxProducts) : eligibleCandidates;
  report.targetProducts = sampled.length;

  const states = new Map<string, ProductState>(); // keyed by asin identifier we hold
  for (const p of sampled) {
    const identifier = p.identifiers[0].value;
    const existingTexts = p.reviews.map((r) => normalizeForDistinct(r.text));
    // Budget counts reviews already on file from either Amazon release, so the two releases
    // together never push a product past --max-per-product.
    const existingAmazon = p.reviews.filter((r) => AMAZON_SOURCES.includes(r.sourceProvider)).length;
    states.set(identifier, {
      productId: p.id,
      slug: p.slug,
      name: p.name,
      category: p.category,
      identifier,
      priceOk: p.priceCurrency === "USD" && (p.priceAmountCents ?? 0) > 0,
      hasUsableImage: p.images.some(isUsableImage),
      hasSpecs: Boolean(p.specsJson),
      existingAmazonReviews: existingAmazon,
      top: new TopReviews(Math.max(0, maxPerProduct - existingAmazon), existingTexts),
      resolvedParent: null,
      matchedSubstantive: 0,
    });
  }
  console.error(`[${category}] ${sampled.length} target products (${report.skippedProductsNotUsVerified} skipped: not published/U.S.-verified or no plain ASIN)`);
  if (sampled.length === 0) return report;

  // ---- 2. Files. ----
  const skipMeta = has("skip-meta") || RELEASE === "2018";
  const reviewPath =
    RELEASE === "2018"
      ? path.join(flag("cache-dir") ?? path.join(".cache", "amazon-reviews-2018"), `${category}.json.gz`)
      : path.join(cacheDir, `${category}.jsonl.gz`);
  const metaPath = path.join(cacheDir, `meta_${category}.jsonl.gz`);
  if (!has("no-download")) {
    await ensureDownloaded(RELEASE === "2018" ? review2018FileUrl(category) : reviewFileUrl(category), reviewPath, (m) => console.error(`  ${m}`));
    if (!skipMeta) await ensureDownloaded(metaFileUrl(category), metaPath, (m) => console.error(`  ${m}`));
  }

  // ---- 3. Review scan. ----
  const targets = new Map<string, TargetProduct>([...states].map(([id, s]) => [id, s]));
  let scanned = 0;
  for await (const line of streamGzipLines(reviewPath, { maxLines: scanLimit, allowTruncated })) {
    scanned++;
    if (scanned % SKIP_PROGRESS_EVERY === 0) console.error(`  scanned ${(scanned / 1e6).toFixed(0)}M review lines, matched ${report.reviewLinesMatched}`);
    const peeked = peekAsins(line);
    // The 2018 release has no parent_asin: a row's own asin is the only key.
    const parentAsin = RELEASE === "2018" ? peeked.asin : peeked.parentAsin;
    const asin = peeked.asin;
    if (!parentAsin) continue;
    if (!targets.has(parentAsin) && !(asin && targets.has(asin))) continue;

    let row: AmazonReviewRow;
    try {
      row = RELEASE === "2018" ? normalize2018Row(JSON.parse(line)) : (JSON.parse(line) as AmazonReviewRow);
    } catch {
      continue;
    }
    const match = matchReview({ parentAsin: row.parent_asin, asin: row.asin ?? null }, targets);
    if (!match) continue;
    report.reviewLinesMatched++;
    if (match.ambiguous) report.ambiguousVariantReviews++;

    const state = states.get(match.target.identifier)!;
    if (!state.resolvedParent) state.resolvedParent = row.parent_asin;

    const rejection = classifyReviewText(row.text);
    if (rejection) {
      report.rejectedReviews[rejection] = (report.rejectedReviews[rejection] ?? 0) + 1;
      continue;
    }
    state.matchedSubstantive++;

    const normalized = normalizeForDistinct(row.text);
    const mentions = isKnownCategory(state.category)
      ? extractAttributeMentions(row.text, row.rating, 5, getCategoryConfig(state.category)).length
      : 0;
    const score = computeReviewQualityScore({
      text: row.text,
      attributeMentionCount: mentions,
      verifiedPurchase: row.verified_purchase ?? null,
      helpfulVotes: row.helpful_vote ?? null,
      siblingNormalizedTexts: [],
    });
    const outcome = state.top.add({ row, score, normalized });
    if (outcome === "duplicate_text") report.duplicateTextSkipped++;
  }
  report.reviewLinesScanned = scanned;
  console.error(`[${category}] scanned ${scanned} review lines, ${report.reviewLinesMatched} matched our products`);

  // ---- 4. Metadata scan (price and image repair). ----
  const metaByParent = new Map<string, AmazonMetaRow>();
  if (!skipMeta) {
    const wanted = new Set<string>();
    for (const s of states.values()) {
      wanted.add(s.identifier);
      if (s.resolvedParent) wanted.add(s.resolvedParent);
    }
    for await (const line of streamGzipLines(metaPath, { allowTruncated })) {
      const { parentAsin } = peekAsins(line);
      if (!parentAsin || !wanted.has(parentAsin)) continue;
      try {
        metaByParent.set(parentAsin, JSON.parse(line) as AmazonMetaRow);
      } catch {
        continue;
      }
      if (metaByParent.size >= wanted.size) break;
    }
  }

  // ---- 5. Repair decisions. ----
  const repairs: {
    state: ProductState;
    meta: AmazonMetaRow;
    priceCents: number | null;
    imageUrls: string[];
    specs: Record<string, string> | null;
  }[] = [];
  for (const state of states.values()) {
    if (state.priceOk && state.hasUsableImage && state.hasSpecs) continue;
    const meta = metaByParent.get(state.identifier) ?? (state.resolvedParent ? metaByParent.get(state.resolvedParent) : undefined);
    if (!meta) continue;
    report.metaFound++;
    const agreement = titlesAgree(state.name, meta.title);
    if (has("verbose")) {
      console.error(`  repair check ${state.identifier}: ours="${state.name}" | theirs="${meta.title}" | ${agreement.compatible ? "agree" : agreement.reason} | price=${String(meta.price)} priceOk=${state.priceOk} imageOk=${state.hasUsableImage}`);
    }
    if (!agreement.compatible) {
      const reason = agreement.reason ?? "unknown";
      report.metaTitleMismatch[reason] = (report.metaTitleMismatch[reason] ?? 0) + 1;
      continue;
    }
    const priceCents = state.priceOk ? null : parseMetaPriceCents(meta.price);
    let imageUrls: string[] = [];
    if (!state.hasUsableImage) {
      const urls = metaImageUrls(meta);
      imageUrls = urls.filter(isAllowedImageUrl).slice(0, 3);
      if (urls.length > 0 && imageUrls.length === 0) report.imageHostNotAllowed++;
    }
    const foundSpecs = state.hasSpecs ? {} : metaSpecs(meta);
    const specs = Object.keys(foundSpecs).length > 0 ? foundSpecs : null;
    if (priceCents !== null || imageUrls.length > 0 || specs) repairs.push({ state, meta, priceCents, imageUrls, specs });
  }
  report.specsFilled = repairs.filter((r) => r.specs !== null).length;
  report.pricesFilled = repairs.filter((r) => r.priceCents !== null).length;
  report.imagesFilled = repairs.filter((r) => r.imageUrls.length > 0).length;

  // ---- 6. Review rows. ----
  const rows: RetailRow[] = [];
  for (const state of states.values()) {
    const selected = state.top.result();
    if (selected.length > 0) report.productsWithNewReviews++;
    for (const { row } of selected) {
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
        identifierValue: state.identifier,
        verifiedPurchase: row.verified_purchase,
        helpfulVotes: row.helpful_vote,
      });
    }
  }
  report.reviewsSelected = rows.length;

  if (dryRun) {
    console.error(`[${category}] dry run: no database writes.`);
    return report;
  }

  // ---- 7. Writes. ----
  for (const { state, priceCents, imageUrls, meta, specs } of repairs) {
    if (specs) {
      await withRetry("specs repair", () =>
        prisma.product.updateMany({
          where: { id: state.productId, specsJson: null },
          data: { specsJson: JSON.stringify(specs) },
        }),
      );
    }
    if (priceCents !== null) {
      await withRetry("price repair", () =>
        prisma.product.update({
          where: { id: state.productId },
          data: {
            priceAmountCents: priceCents,
            priceCurrency: "USD",
            priceText: AMAZON_REVIEWS_2023_PRICE_TEXT,
            priceObservedAt: new Date(AMAZON_REVIEWS_2023_SNAPSHOT_DATE),
          },
        }),
      );
    }
    if (imageUrls.length > 0) {
      await withRetry("image repair", async () => {
        // Re-check inside the retry so a retry after a half-applied write cannot add the same image twice.
        const existing = await prisma.productImage.findMany({ where: { productId: state.productId }, select: { url: true } });
        const have = new Set(existing.map((e) => e.url));
        const fresh = imageUrls.filter((url) => !have.has(url));
        if (fresh.length === 0) return;
        await prisma.productImage.createMany({
          data: fresh.map((url) => ({
            productId: state.productId,
            url,
            kind: "official",
            attribution: "Amazon",
            sourceUrl: `https://www.amazon.com/dp/${meta.parent_asin}`,
          })),
        });
      });
    }
  }

  const BATCH = 500;
  for (let i = 0; i < rows.length; i += BATCH) {
    const batchRows = rows.slice(i, i + BATCH);
    const summary = await withRetry("stage batch", () =>
      stageRetailRows({ source: PROVIDER, datasetId: DATASET_ID, config: category, rows: batchRows }),
    );
    report.staged += summary.staged;
    report.stageDuplicates += summary.duplicate;
  }

  // Publish everything staged for this source that is not live yet. Loops because one call
  // publishes at most `limit` rows.
  for (;;) {
    const published = await withRetry("publish", () => publishEligibleRecords(PROVIDER, { limit: 2000 }));
    if (published.blocked) throw new Error(published.blockedReason);
    report.reviewsPublished += published.published;
    report.reviewsAlreadyPublished += published.alreadyPublished;
    if (published.published + published.alreadyPublished === 0 || published.considered < 2000) break;
  }

  const refresh = await withRetry("eligibility refresh", () =>
    refreshProductEligibility({ productIds: [...states.values()].map((s) => s.productId) }),
  );
  report.eligibilityRefreshed = refresh.productsChecked;
  return report;
}

async function main(): Promise<void> {
  if (has("help")) {
    console.log("See the header comment of scripts/enrich-from-amazon-2023.ts for usage.");
    return;
  }
  const categoryFlag = flag("category") ?? "Electronics";
  const categories = categoryFlag === "all" ? Object.keys(AMAZON_FILE_TO_PRODUCT_CATEGORIES) : [categoryFlag];

  mkdirSync(path.join(".cache", "audit"), { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  // Each category's report is printed and saved the moment it finishes, so a failure in a
  // later category never loses an earlier category's numbers.
  for (const category of categories) {
    const report = await enrichCategory(category);
    const output = JSON.stringify(report, null, 2);
    console.log(output);
    writeFileSync(path.join(".cache", "audit", `enrich-${category}-${has("dry-run") ? "dry-" : ""}${stamp}.json`), output);
  }
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? (error.stack ?? error.message) : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
