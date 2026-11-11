import "dotenv/config";
import { readFileSync } from "node:fs";
import path from "node:path";
import { parse } from "csv-parse/sync";
import { prisma } from "../lib/db";
import { stageRetailRows, type RetailRow } from "../lib/datasets/stageRetailRows";
import { publishEligibleRecords } from "../lib/datasets/publish";
import { resolveKaggleDatasetDir } from "./kaggleResolve";
import { classifyProductCategory } from "../lib/matching/productCategoryClassifier";

/**
 * Local-only importer for promptcloud/walmart-product-reviews-dataset (CC0, real
 * walmart.com US reviews, scraped by the dataset's own creator, PromptCloud/DataStock).
 * See scripts/kaggle-sales-import/README.md for the license/provenance writeup.
 * Non-commercial, local-dev discipline identical to the other sources.
 *
 * This CSV has no product-level price data at all, and no stable product title/listing
 * fields beyond the review page itself, so every product created from it has
 * priceAmountCents left null ("Price unavailable") and a name/category derived only from
 * the review's own Title field where present.
 *
 * Usage:
 *   npm run import:walmart -- --limit 500 --dry-run
 *   npm run import:walmart -- --limit 500 --batch-size 50
 *   npm run import:walmart -- --limit 500 --publish
 */

const HANDLE = "promptcloud/walmart-product-reviews-dataset";
const PROVIDER = "walmart_promptcloud";
const CATEGORY = "electronics";
const CSV_FILE = "marketing_sample_for_walmart_com-walmart_product_reviews__20200401_20200630__30k_data.csv";

interface WalmartRow {
  "Uniq Id": string;
  "Crawl Timestamp": string;
  Pageurl: string;
  Website: string;
  Title: string;
  Rating: string;
  Review: string;
  "Reviewer Name": string;
  "Review Upvotes": string;
  "Review Downvotes": string;
  "Verified Purchaser": string;
  "Recommended Purchase": string;
  "Review Date": string;
  "Five Star": string;
  "Four Star": string;
  "Three Star": string;
  "Two Star": string;
  "One Star": string;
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

/** Walmart product ids embedded in the review page URL, e.g.
 * https://www.walmart.com/reviews/product/831078728 -> 831078728. This is the only stable
 * per-product identifier this CSV carries (no SKU/UPC column). */
function productIdFromUrl(url: string): string | undefined {
  const match = /\/product\/(\d+)/.exec(url ?? "");
  return match?.[1];
}

async function main(): Promise<void> {
  const flags = parseFlags(process.argv.slice(2));
  const limit = flags.limit ? Number(flags.limit) : 500;
  const batchSize = flags["batch-size"] ? Number(flags["batch-size"]) : 50;
  const dryRun = Boolean(flags["dry-run"]);
  const confirmLargeImport = Boolean(flags["confirm-large-import"]);
  const publish = Boolean(flags.publish);

  console.warn(
    `Upserting SourceRule "${PROVIDER}": storageAllowed/displayAllowed/aiProcessingAllowed = true.\n` +
      "LOCAL, NON-COMMERCIAL DEV USE ONLY (dataset license: CC0, but scraped from walmart.com by " +
      "the dataset's own creator (PromptCloud/DataStock); CC0 does not itself confirm " +
      "redistribution rights over someone else's content). Flip these to false before any " +
      "public/commercial deployment.",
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
          "Local, non-commercial class-project dev import only. The dataset's CC0 tag is " +
          "self-applied by a scraper over walmart.com content it does not own; treated the same " +
          "as this project's other not-fully-rights-clear sources, acceptable for non-commercial " +
          "demo use only. See DECISIONS.md.",
        refreshNote: "Static CSV sample via kagglehub (30K of a 512K-row full dataset). Re-run to re-check for new rows; deduped by Uniq Id.",
        deletionNote:
          "To remove: set all three SourceRule booleans to false, then delete Review rows where " +
          "sourceProvider='walmart_promptcloud' and any Product rows only reachable via that source's walmart_product_id identifiers.",
      },
      update: { storageAllowed: true, displayAllowed: true, aiProcessingAllowed: true },
    });
  }

  console.error(`Resolving ${HANDLE} via kagglehub (reuses local cache if already downloaded)...`);
  const dir = resolveKaggleDatasetDir(HANDLE);
  console.error(`Dataset dir: ${dir}`);

  const csv = readFileSync(path.join(dir, CSV_FILE), "utf-8");
  const allRows = parse(csv, { columns: true, skip_empty_lines: true }) as WalmartRow[];
  console.error(`Read ${allRows.length} rows; processing up to ${limit}.`);

  const limited = allRows.slice(0, limit);
  const rows: RetailRow[] = [];
  const firstRowForProduct = new Set<string>();
  let skippedNoProductId = 0;
  let skippedEmptyText = 0;

  for (const r of limited) {
    const productId = productIdFromUrl(r.Pageurl);
    if (!productId) {
      skippedNoProductId++;
      continue;
    }
    const text = (r.Review ?? "").trim();
    if (!text) {
      skippedEmptyText++;
      continue;
    }

    const isFirstForProduct = !firstRowForProduct.has(productId);
    firstRowForProduct.add(productId);

    const row: RetailRow = {
      rowIndex: rows.length,
      externalReviewId: r["Uniq Id"],
      text,
      rating: r.Rating ? Number(r.Rating) : undefined,
      ratingScale: r.Rating ? 5 : undefined,
      date: r["Review Date"] || undefined,
      sourceName: r["Reviewer Name"] || "Walmart customer",
      sourceUrl: r.Pageurl || undefined,
      identifierType: "walmart_product_id",
      identifierValue: productId,
    };

    if (isFirstForProduct) {
      // No stable product title column in this CSV; the review's own Title is the closest
      // thing to a listing name, so it is honestly not a great product name. Fall back to
      // a generic, clearly-labeled placeholder when a row's Title is blank, never guessed.
      const name = r.Title && r.Title.trim() ? r.Title.trim() : `Walmart listing ${productId}`;
      row.create = {
        identifierType: "walmart_product_id",
        identifierValue: productId,
        name,
        brand: "Not stated",
        // This CSV has no category/department column at all, only the title. Classify it
        // by title keyword against the real category vocabulary, falling back to the
        // default CATEGORY only when nothing matches, rather than hardcoding every
        // Walmart product as "electronics" regardless of what it actually is.
        category: classifyProductCategory(name, CATEGORY),
        summary: name.slice(0, 300),
        // No price column exists in this dataset at all: priceAmountCents stays unset,
        // "Price unavailable" renders honestly rather than guessing.
        availabilityCountry: r.Website?.trim() === "walmart.com" ? "US" : undefined,
        retailerRatingAverage: undefined, // no direct average column, only star-count distribution below
        retailerRatingCount:
          r["Five Star"] || r["Four Star"] || r["Three Star"] || r["Two Star"] || r["One Star"]
            ? [r["Five Star"], r["Four Star"], r["Three Star"], r["Two Star"], r["One Star"]]
                .map((v) => Number(v) || 0)
                .reduce((a, b) => a + b, 0)
            : undefined,
        retailerRatingSource: "Walmart",
      };
    }

    rows.push(row);
  }

  console.error(
    `Built ${rows.length} rows (skipped ${skippedNoProductId} with no parseable product id, ${skippedEmptyText} with empty review text).`,
  );

  if (dryRun) {
    console.log(JSON.stringify({ dryRun: true, rowsRead: limited.length, rowsBuilt: rows.length }, null, 2));
    return;
  }

  const totals = { processed: 0, staged: 0, duplicate: 0, failed: 0 };
  for (let i = 0; i < rows.length; i += batchSize) {
    const batch = rows.slice(i, i + batchSize);
    const summary = await stageRetailRows({
      source: PROVIDER,
      datasetId: HANDLE,
      config: "20200401_20200630",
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

  console.log(JSON.stringify({ ...totals, publishSummary }, null, 2));
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? (error.stack ?? error.message) : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
