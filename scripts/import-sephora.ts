import "dotenv/config";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { parse } from "csv-parse/sync";
import { prisma } from "../lib/db";
import { stageRetailRows, type RetailRow } from "../lib/datasets/stageRetailRows";
import { publishEligibleRecords } from "../lib/datasets/publish";
import { resolveKaggleDatasetDir } from "./kaggleResolve";
import { evaluateStrictCreateEligibility, type StrictGateFailureReason } from "../lib/datasets/strictPublishGate";

/**
 * Importer for Kaggle's nadyinky/sephora-products-and-skincare-reviews. Genuinely CC BY 4.0
 * (confirmed via the dataset page's own schema.org JSON-LD license field), unlike every
 * other dataset source this project has used: a real, clean, commercially usable license
 * with one requirement, attribution (see app/trust/page.tsx and DECISIONS.md).
 *
 * Real header checked live before writing this (2026-11-13): product_info.csv has NO image
 * URL column at all, and the review CSVs have no verified-purchase-equivalent field, only
 * is_recommended/helpfulness/total_pos_feedback_count/total_neg_feedback_count. This means
 * every row here fails the strict image gate (lib/datasets/strictPublishGate.ts) applied to
 * new imports, so this source creates no new products with this file alone; its real
 * contribution this round is staged review text and ratings, honestly left in
 * DatasetImportRecord as "needs review" at publish time (visible in /admin), not hidden or
 * worked around with an invented or scraped image, per rule 8.
 *
 * Usage:
 *   npm run import:sephora -- --limit 300 --dry-run
 *   npm run import:sephora -- --limit 300 --batch-size 50
 *   npm run import:sephora -- --limit 300 --publish
 */

const HANDLE = "nadyinky/sephora-products-and-skincare-reviews";
const PROVIDER = "sephora_skincare";
const CATEGORY = "beauty_personal_care";
const PRODUCT_FILE = "product_info.csv";
const REVIEW_FILE_PREFIX = "reviews_";

interface SephoraProductRow {
  product_id: string;
  product_name: string;
  brand_name: string;
  price_usd: string;
  secondary_category: string;
  tertiary_category: string;
  rating: string;
  reviews: string;
}

interface SephoraReviewRow {
  author_id: string;
  rating: string;
  total_feedback_count: string;
  total_pos_feedback_count: string;
  submission_time: string;
  review_text: string;
  product_id: string;
}

function parseFlags(argv: string[]): Record<string, string | boolean> {
  const flags: Record<string, string | boolean> = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith("--")) continue;
    const key = arg.slice(2);
    const next = argv[i + 1];
    if (next && !next.startsWith("--")) {
      flags[key] = next;
      i++;
    } else {
      flags[key] = true;
    }
  }
  return flags;
}

function parsePriceCents(priceUsd: string | undefined): number | null {
  if (!priceUsd) return null;
  const parsed = Number.parseFloat(priceUsd.replace(/[^0-9.]/g, ""));
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return Math.round(parsed * 100);
}

async function main(): Promise<void> {
  const flags = parseFlags(process.argv.slice(2));
  if (flags.help) {
    console.log(
      "Usage: npm run import:sephora -- [--limit N] [--batch-size N] [--dry-run] " +
        "[--confirm-large-import] [--publish]",
    );
    return;
  }

  const limit = flags.limit ? Number(flags.limit) : 300;
  const batchSize = flags["batch-size"] ? Number(flags["batch-size"]) : 50;
  const dryRun = Boolean(flags["dry-run"]);
  const confirmLargeImport = Boolean(flags["confirm-large-import"]);
  const publish = Boolean(flags.publish);

  console.warn(
    `Upserting SourceRule "${PROVIDER}": storageAllowed/displayAllowed/aiProcessingAllowed = true.\n` +
      "CC BY 4.0 (Attribution 4.0 International), confirmed via the dataset page's own schema.org " +
      "license field: a real, clean, commercially usable license. Its one requirement is " +
      "attribution, not a local-only restriction like this project's other dataset sources. " +
      "See app/trust/page.tsx and DECISIONS.md.",
  );
  if (!dryRun) {
    await prisma.sourceRule.upsert({
      where: { provider: PROVIDER },
      create: {
        provider: PROVIDER,
        storageAllowed: true,
        displayAllowed: true,
        aiProcessingAllowed: true,
        retentionNote:
          "Genuinely CC BY 4.0 (Attribution 4.0 International), confirmed via the Kaggle page's " +
          "own schema.org JSON-LD license field. Unlike this project's other dataset sources, " +
          "this one is not local-only pending clearance: the license already permits this use, " +
          "commercial included, with attribution. Attribution is given in app/trust/page.tsx.",
        refreshNote:
          "Static CSV snapshot (product_info.csv + reviews_*.csv) via kagglehub. Re-run to " +
          "re-check for new rows; deduped by product_id/review row index.",
        deletionNote:
          "To remove: set all three SourceRule booleans to false, then delete Review rows " +
          "where sourceProvider='sephora_skincare' and any Product rows only reachable via " +
          "their 'sephora_product_id' identifiers.",
      },
      update: { storageAllowed: true, displayAllowed: true, aiProcessingAllowed: true },
    });
  }

  console.error(`Resolving ${HANDLE} via kagglehub (reuses local cache if already downloaded)...`);
  const dir = resolveKaggleDatasetDir(HANDLE);
  console.error(`Dataset dir: ${dir}`);

  const productsCsv = readFileSync(path.join(dir, PRODUCT_FILE), "utf-8");
  const products = parse(productsCsv, { columns: true, skip_empty_lines: true }) as SephoraProductRow[];
  const productById = new Map(products.map((p) => [p.product_id, p]));
  console.error(`Read ${products.length} products.`);

  const reviewFiles = readdirSync(dir).filter((f) => f.startsWith(REVIEW_FILE_PREFIX) && f.endsWith(".csv"));
  let allReviews: SephoraReviewRow[] = [];
  for (const file of reviewFiles) {
    const csv = readFileSync(path.join(dir, file), "utf-8");
    // Not push(...rows): these filenames are product-index ranges, not review counts, and
    // the real file sizes are large enough (part of ~1M total reviews) that spreading into
    // push() overflows the call stack. concat() handles an arbitrarily large array.
    allReviews = allReviews.concat(parse(csv, { columns: true, skip_empty_lines: true }) as SephoraReviewRow[]);
  }
  console.error(`Read ${allReviews.length} reviews across ${reviewFiles.length} files.`);

  const limited = allReviews.slice(0, limit);
  const rows: RetailRow[] = [];
  const firstForProduct = new Set<string>();
  const skipCounts: Record<StrictGateFailureReason | "no_matching_product" | "empty_text", number> = {
    no_positive_price: 0,
    no_real_image: 0,
    no_matching_product: 0,
    empty_text: 0,
  };

  for (const r of limited) {
    const text = (r.review_text ?? "").trim();
    if (!text) {
      skipCounts.empty_text++;
      continue;
    }
    const product = productById.get(r.product_id);
    if (!product) {
      skipCounts.no_matching_product++;
      continue;
    }

    const priceAmountCents = parsePriceCents(product.price_usd);
    // Checked on every row for this listing: Sephora's own CSV carries no image URL column
    // at all, so this gate fails for every row, every time, by design this round. Reported
    // honestly, not worked around with a scraped or invented image, per rule 8.
    const gate = evaluateStrictCreateEligibility({
      priceAmountCents,
      priceCurrency: priceAmountCents != null ? "USD" : null,
      images: [],
    });
    // gate.eligible is unreachable with this dataset today (no image column ever passes);
    // kept as a real check, not hardcoded to false, so a future CSV revision with real
    // images would not need this loop rewritten.
    if (!gate.eligible && gate.reason) skipCounts[gate.reason]++;

    const isFirst = !firstForProduct.has(r.product_id);
    firstForProduct.add(r.product_id);

    const row: RetailRow = {
      rowIndex: rows.length,
      externalReviewId: `${r.product_id}:${r.author_id}:${r.submission_time}`,
      text,
      rating: r.rating ? Number(r.rating) : undefined,
      ratingScale: r.rating ? 5 : undefined,
      date: r.submission_time || undefined,
      sourceName: "Sephora customer",
      identifierType: "sephora_product_id",
      identifierValue: r.product_id,
      helpfulVotes: r.total_pos_feedback_count ? Number(r.total_pos_feedback_count) : undefined,
      // No verified-purchase-equivalent column exists in this dataset; left unset, never
      // guessed, consistent with Review.verifiedPurchase's "null means not stated" contract.
      create: isFirst && gate.eligible
        ? {
            identifierType: "sephora_product_id",
            identifierValue: r.product_id,
            name: product.product_name,
            brand: product.brand_name || "Not stated",
            category: CATEGORY,
            subcategory: product.tertiary_category || product.secondary_category || undefined,
            summary: product.product_name,
            priceAmountCents: priceAmountCents ?? undefined,
            priceCurrency: priceAmountCents != null ? "USD" : undefined,
            availabilityCountry: "US",
            retailerRatingAverage: product.rating ? Number(product.rating) : undefined,
            retailerRatingCount: product.reviews ? Number(product.reviews) : undefined,
            retailerRatingSource: "Sephora",
          }
        : undefined,
    };

    rows.push(row);
  }

  console.error(`Built ${rows.length} rows. Skip counts: ${JSON.stringify(skipCounts)}`);

  if (dryRun) {
    console.log(
      JSON.stringify({ dryRun: true, reviewsRead: limited.length, rowsBuilt: rows.length, skipCounts }, null, 2),
    );
    return;
  }

  const totals = { processed: 0, staged: 0, duplicate: 0, failed: 0 };
  for (let i = 0; i < rows.length; i += batchSize) {
    const batch = rows.slice(i, i + batchSize);
    const summary = await stageRetailRows({
      source: PROVIDER,
      datasetId: HANDLE,
      config: "product_info+reviews",
      rows: batch,
      confirmLargeImport,
    });
    totals.processed += summary.processed;
    totals.staged += summary.staged;
    totals.duplicate += summary.duplicate;
    totals.failed += summary.failed;
    console.error(`  batch ${Math.floor(i / batchSize) + 1}: ${JSON.stringify(summary)}`);
  }

  let publishSummary = null;
  if (publish) {
    publishSummary = await publishEligibleRecords(PROVIDER, { limit: rows.length + 100, confirmLargeImport });
    console.error(`Publish: ${JSON.stringify(publishSummary)}`);
  }

  console.log(JSON.stringify({ skipCounts, ...totals, publishSummary }, null, 2));
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? (error.stack ?? error.message) : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
