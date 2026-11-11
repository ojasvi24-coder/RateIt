import "dotenv/config";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "csv-parse/sync";
import { prisma } from "../lib/db";
import { manualImportAdapter } from "../lib/ingestion/adapters/manual-import";
import { runIngestion } from "../lib/ingestion/engine";
import type { RawImportReview } from "../lib/ingestion/types";

/**
 * Local-only importer for the Kaggle "Amazon Sales Dataset"
 * (karkavelrajaj/amazon-sales-dataset, CC BY-NC-SA 4.0). See
 * scripts/kaggle-sales-import/README.md for the license/provenance writeup and
 * DECISIONS.md for why the SourceRule this script sets is local-dev-only.
 *
 * Usage:
 *   npm run import:kaggle-sales -- --limit 500 --dry-run
 *   npm run import:kaggle-sales -- --limit 500 --batch-size 50
 *   npm run import:kaggle-sales -- --limit 500 --publish
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const KAGGLE_DIR = path.join(__dirname, "kaggle-sales-import");
const SOURCE_REF = "kaggle:karkavelrajaj/amazon-sales-dataset";
const PROVIDER = "amazon_sales_kaggle";
const SAFETY_CEILING = 2000;

// Built from a real inspection of the CSV's distinct top-level `category` values
// (scripts/kaggle-sales-import/inspect_dataset.py), not guessed. 1427 of 1465 real rows
// (97%) fall under Electronics/Computers&Accessories/Home&Kitchen alone.
const CATEGORY_MAP: Record<string, string> = {
  "Electronics": "electronics",
  "Computers&Accessories": "electronics",
  "OfficeProducts": "electronics",
  "Home&Kitchen": "home_kitchen",
  "MusicalInstruments": "gaming_toys_hobbies",
  "Toys&Games": "gaming_toys_hobbies",
  "HomeImprovement": "tools_automotive_pet",
  "Car&Motorbike": "tools_automotive_pet",
  "Health&PersonalCare": "beauty_personal_care",
};

interface CsvRow {
  product_id: string;
  product_name: string;
  category: string;
  discounted_price: string;
  actual_price: string;
  discount_percentage: string;
  rating: string;
  rating_count: string;
  about_product: string;
  user_id: string;
  user_name: string;
  review_id: string;
  review_title: string;
  review_content: string;
  img_link: string;
  product_link: string;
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

function printUsage(): void {
  console.error(
    [
      "Usage: npm run import:kaggle-sales -- [options]",
      "",
      `  --limit <n>             product rows to read from the CSV (default 200, ceiling ${SAFETY_CEILING} without --confirm-large-import)`,
      "  --batch-size <n>        review rows per runIngestion batch (default 50, max 500)",
      "  --dry-run               validate and report counts; write nothing",
      "  --confirm-large-import  required if --limit exceeds the safety ceiling",
      "  --publish               flip products created by this run from draft to published",
    ].join("\n"),
  );
}

function resolveCsvPath(): string {
  const venvPython = path.join(
    KAGGLE_DIR,
    process.platform === "win32" ? ".venv/Scripts/python.exe" : ".venv/bin/python",
  );
  const output = execFileSync(venvPython, ["resolve_path.py"], { cwd: KAGGLE_DIR, encoding: "utf-8" });
  return output.trim();
}

function isUrlOnly(text: string): boolean {
  return /^https?:\/\/\S+$/i.test(text.trim());
}

function buildSpecs(row: CsvRow): Record<string, string> {
  const specs: Record<string, string> = {};
  if (row.rating) {
    specs["Amazon-reported rating (as recorded in source CSV, not independently verified by RateIt)"] = row.rating;
  }
  if (row.rating_count) {
    specs["Amazon-reported rating count (Amazon's own aggregate, not the review texts imported below)"] =
      row.rating_count;
  }
  if (row.actual_price) {
    specs["Actual price (as recorded in source dataset; historical, not current pricing)"] = row.actual_price;
  }
  if (row.discounted_price) {
    specs["Discounted price (as recorded in source dataset; historical, not current pricing)"] =
      row.discounted_price;
  }
  if (row.discount_percentage) {
    specs["Discount percentage (as recorded in source dataset)"] = row.discount_percentage;
  }
  return specs;
}

function buildPriceText(row: CsvRow): string | undefined {
  if (!row.discounted_price && !row.actual_price) return undefined;
  const parts = [
    row.discounted_price || null,
    row.actual_price ? `was ${row.actual_price}` : null,
    row.discount_percentage ? `${row.discount_percentage} off` : null,
  ].filter((p): p is string => Boolean(p));
  return `${parts.join(", ")} (as recorded in dataset, not current pricing)`;
}

interface SplitReview {
  reviewId?: string;
  text: string;
  userName?: string;
}

/**
 * Splits a product row's comma-joined review fields into individual reviews, but only
 * when review_id, user_id, review_title, review_content, and user_name all split into the
 * SAME segment count. review_id/user_id are strict Amazon id formats (never contain a
 * comma); review_title/review_content/user_name are free text and sometimes do, which
 * over-splits them relative to review_id's count. When that happens, never guess which
 * fragment belongs to which review: fall back to one aggregate review for the whole row.
 * Confirmed against real sample rows (see scripts/kaggle-sales-import/README.md).
 */
function splitReviews(row: CsvRow): { reviews: SplitReview[]; aggregated: boolean } {
  const ids = row.review_id.split(",").map((s) => s.trim());
  const n = ids.length;
  const userIds = row.user_id.split(",").map((s) => s.trim());
  const contents = row.review_content.split(",").map((s) => s.trim());
  const names = row.user_name.split(",").map((s) => s.trim());
  const titles = row.review_title.split(",").map((s) => s.trim());

  if (userIds.length === n && contents.length === n && names.length === n && titles.length === n) {
    const reviews: SplitReview[] = [];
    for (let i = 0; i < n; i++) {
      if (!contents[i] || isUrlOnly(contents[i])) continue;
      reviews.push({ reviewId: ids[i], text: contents[i], userName: names[i] });
    }
    return { reviews, aggregated: false };
  }

  const aggregateText = row.review_content.trim();
  if (!aggregateText || isUrlOnly(aggregateText)) return { reviews: [], aggregated: true };
  return { reviews: [{ text: aggregateText }], aggregated: true };
}

async function main(): Promise<void> {
  const flags = parseFlags(process.argv.slice(2));
  if (flags.help) {
    printUsage();
    return;
  }
  const limit = flags.limit ? Number(flags.limit) : 200;
  const batchSize = flags["batch-size"] ? Number(flags["batch-size"]) : 50;
  const dryRun = Boolean(flags["dry-run"]);
  const confirmLarge = Boolean(flags["confirm-large-import"]);
  const publish = Boolean(flags.publish);

  if (limit > SAFETY_CEILING && !confirmLarge) {
    console.error(
      `--limit ${limit} exceeds the safety ceiling of ${SAFETY_CEILING}. Pass --confirm-large-import to proceed.`,
    );
    process.exit(1);
  }

  console.warn(
    `Upserting SourceRule "${PROVIDER}": storageAllowed/displayAllowed/aiProcessingAllowed = true.\n` +
      "LOCAL, NON-COMMERCIAL DEV USE ONLY (dataset license: CC BY-NC-SA 4.0). Flip these to false " +
      "before any public/commercial deployment. See DECISIONS.md.",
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
          "Local, non-commercial class-project dev import only (dataset license: CC BY-NC-SA 4.0). " +
          "Not cleared for public or commercial deployment; the uploader's NC tag does not establish " +
          "redistribution rights over Amazon's own data beyond this use. See DECISIONS.md.",
        refreshNote:
          "Static CSV snapshot via kagglehub, not a live feed. Re-run `npm run import:kaggle-sales` to " +
          "re-check for new rows; existing products/reviews are deduped by Amazon product_id/review_id.",
        deletionNote:
          "To remove: set storageAllowed/displayAllowed/aiProcessingAllowed to false on this SourceRule, " +
          "then delete Review rows where sourceProvider='amazon_sales_kaggle' and any Product rows only " +
          "reachable via that source's ProductIdentifier (type 'asin').",
      },
      update: { storageAllowed: true, displayAllowed: true, aiProcessingAllowed: true },
    });
  }

  console.error("Resolving dataset CSV path via kagglehub (reuses the local cache if already downloaded)...");
  const csvPath = resolveCsvPath();
  console.error(`CSV: ${csvPath}`);
  const csvText = readFileSync(csvPath, "utf-8");
  const rows = parse(csvText, { columns: true, skip_empty_lines: true }) as CsvRow[];
  console.error(`Read ${rows.length} rows from the CSV; processing up to ${limit}.`);

  const limited = rows.slice(0, limit);

  let skippedUnmappedCategory = 0;
  const categoryTally: Record<string, number> = {};
  const allReviewRows: RawImportReview[] = [];
  let amazonReportedRatingCountSum = 0;

  for (const row of limited) {
    const topLevel = row.category.split("|")[0]?.trim();
    const mappedCategory = CATEGORY_MAP[topLevel];
    if (!mappedCategory) {
      skippedUnmappedCategory++;
      continue;
    }

    const { reviews, aggregated } = splitReviews(row);
    if (reviews.length === 0) continue;

    categoryTally[mappedCategory] = (categoryTally[mappedCategory] ?? 0) + 1;
    const ratingCountNum = Number((row.rating_count || "0").replace(/,/g, ""));
    if (!Number.isNaN(ratingCountNum)) amazonReportedRatingCountSum += ratingCountNum;

    const aboutFirstSegment = row.about_product?.split("|")[0]?.trim();
    const summary = (aboutFirstSegment || row.product_name).slice(0, 300);
    const specs = buildSpecs(row);
    const priceText = buildPriceText(row);
    const images =
      row.img_link && /^https?:\/\//i.test(row.img_link)
        ? [
            {
              url: row.img_link,
              kind: "official" as const,
              attribution:
                "Image via Amazon product listing, Amazon Sales Dataset (Kaggle), local non-commercial import",
              sourceUrl: row.product_link || undefined,
            },
          ]
        : undefined;

    reviews.forEach((review, i) => {
      const product =
        i === 0
          ? {
              create: {
                name: row.product_name,
                brand: "Not stated",
                category: mappedCategory,
                summary,
                priceText,
                specs: Object.keys(specs).length > 0 ? specs : undefined,
                images,
                identifiers: [{ type: "asin", value: row.product_id }],
              },
            }
          : { identifier: { type: "asin", value: row.product_id } };

      allReviewRows.push({
        product,
        text: review.text,
        sourceType: "marketplace",
        sourceName:
          review.userName ||
          (aggregated
            ? "Multiple Amazon customers (aggregated; individual reviewers not separable in source data)"
            : "Amazon customer (via Kaggle Amazon Sales Dataset)"),
        sourceUrl: row.product_link || undefined,
        externalReviewId: review.reviewId ?? row.product_id,
      });
    });
  }

  console.error(`Mapped categories: ${JSON.stringify(categoryTally)}`);
  console.error(`Skipped (unmapped category): ${skippedUnmappedCategory}`);
  console.error(`Built ${allReviewRows.length} review rows from ${limited.length} product rows.`);

  if (dryRun) {
    console.log(
      JSON.stringify(
        {
          dryRun: true,
          productRowsRead: limited.length,
          reviewRowsBuilt: allReviewRows.length,
          categoryTally,
          skippedUnmappedCategory,
          amazonReportedRatingCountSum,
        },
        null,
        2,
      ),
    );
    return;
  }

  const runIds: string[] = [];
  const totals = { itemsFound: 0, itemsImported: 0, itemsDuplicate: 0, itemsUnmatched: 0 };
  for (let i = 0; i < allReviewRows.length; i += batchSize) {
    const batch = allReviewRows.slice(i, i + batchSize);
    const validated = await manualImportAdapter.fetchRaw(batch);
    const summary = await runIngestion(PROVIDER, validated, { sourceRef: SOURCE_REF });
    runIds.push(summary.runId);
    totals.itemsFound += summary.itemsFound;
    totals.itemsImported += summary.itemsImported;
    totals.itemsDuplicate += summary.itemsDuplicate;
    totals.itemsUnmatched += summary.itemsUnmatched;
    console.error(`  batch ${Math.floor(i / batchSize) + 1}: ${JSON.stringify(summary)}`);
  }

  let productsPublished = 0;
  if (publish) {
    const issues = await prisma.ingestionIssue.findMany({
      where: { ingestionRunId: { in: runIds }, type: "new_product_created" },
      select: { productId: true },
    });
    const productIds = [...new Set(issues.map((i) => i.productId).filter((id): id is string => Boolean(id)))];
    if (productIds.length > 0) {
      const result = await prisma.product.updateMany({
        where: { id: { in: productIds }, status: "draft" },
        data: { status: "published" },
      });
      productsPublished = result.count;
    }
  }

  console.log(
    JSON.stringify(
      {
        productRowsRead: limited.length,
        skippedUnmappedCategory,
        categoryTally,
        reviewRowsBuilt: allReviewRows.length,
        ...totals,
        productsPublished,
        amazonReportedRatingCountSum,
        individualReviewTextsImported: totals.itemsImported,
      },
      null,
      2,
    ),
  );
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
