import "dotenv/config";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { parse } from "csv-parse/sync";
import { prisma } from "../lib/db";
import { stageRetailRows, type RetailRow } from "../lib/datasets/stageRetailRows";
import { publishEligibleRecords } from "../lib/datasets/publish";
import { resolveKaggleDatasetDir } from "./kaggleResolve";

/**
 * Local-only importer for grikomsn/amazon-cell-phones-reviews (CC0, real amazon.com US
 * listings, scraped by the dataset's own creator). See scripts/kaggle-sales-import/
 * README.md for the license/provenance writeup. Non-commercial, local-dev discipline
 * identical to last session's amazon_sales_kaggle import.
 *
 * Usage:
 *   npm run import:grikomsn -- --limit 500 --dry-run
 *   npm run import:grikomsn -- --limit 500 --batch-size 50
 *   npm run import:grikomsn -- --limit 500 --publish
 */

const HANDLE = "grikomsn/amazon-cell-phones-reviews";
const PROVIDER = "grikomsn_cellphones";
const CATEGORY = "electronics";

interface ItemRow {
  asin: string;
  brand: string;
  title: string;
  url: string;
  image: string;
  rating: string;
  reviewUrl: string;
  totalReviews: string;
  price: string;
  originalPrice: string;
}

interface ReviewRow {
  asin: string;
  name: string;
  rating: string;
  date: string;
  verified: string;
  title: string;
  body: string;
  helpfulVotes: string;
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

function priceCents(raw: string | undefined): number | undefined {
  const n = Number(raw);
  if (!raw || Number.isNaN(n) || n <= 0) return undefined;
  return Math.round(n * 100);
}

function syntheticReviewId(asin: string, name: string, date: string, body: string): string {
  return createHash("sha256").update(`${asin}|${name}|${date}|${body}`).digest("hex").slice(0, 24);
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
      "LOCAL, NON-COMMERCIAL DEV USE ONLY (dataset license: CC0, but scraped from amazon.com by " +
      "the dataset's own creator; CC0 does not itself confirm redistribution rights over " +
      "someone else's content). Flip these to false before any public/commercial deployment.",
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
          "self-applied by a scraper over amazon.com content it does not own; treated the same " +
          "as this project's other not-fully-rights-clear sources, acceptable for non-commercial " +
          "demo use only. See DECISIONS.md.",
        refreshNote: "Static CSV snapshot via kagglehub. Re-run to re-check for new rows; deduped by review content hash.",
        deletionNote:
          "To remove: set all three SourceRule booleans to false, then delete Review rows where " +
          "sourceProvider='grikomsn_cellphones' and any Product rows only reachable via that source's asin identifiers.",
      },
      update: { storageAllowed: true, displayAllowed: true, aiProcessingAllowed: true },
    });
  }

  console.error(`Resolving ${HANDLE} via kagglehub (reuses local cache if already downloaded)...`);
  const dir = resolveKaggleDatasetDir(HANDLE);
  console.error(`Dataset dir: ${dir}`);

  const itemsCsv = readFileSync(path.join(dir, "20191226-items.csv"), "utf-8");
  const reviewsCsv = readFileSync(path.join(dir, "20191226-reviews.csv"), "utf-8");
  const items = parse(itemsCsv, { columns: true, skip_empty_lines: true }) as ItemRow[];
  const reviews = parse(reviewsCsv, { columns: true, skip_empty_lines: true }) as ReviewRow[];

  const itemByAsin = new Map(items.map((it) => [it.asin, it]));
  console.error(`Read ${items.length} items, ${reviews.length} reviews; processing up to ${limit} reviews.`);

  const limited = reviews.slice(0, limit);
  const rows: RetailRow[] = [];
  let skippedNoItem = 0;
  let skippedEmptyText = 0;
  const firstRowForAsin = new Set<string>();

  for (const r of limited) {
    const item = itemByAsin.get(r.asin);
    if (!item) {
      skippedNoItem++;
      continue;
    }
    const text = (r.body ?? "").trim();
    if (!text) {
      skippedEmptyText++;
      continue;
    }

    const isFirstForAsin = !firstRowForAsin.has(r.asin);
    firstRowForAsin.add(r.asin);

    const row: RetailRow = {
      rowIndex: rows.length,
      externalReviewId: syntheticReviewId(r.asin, r.name, r.date, r.body),
      text,
      rating: r.rating ? Number(r.rating) : undefined,
      ratingScale: r.rating ? 5 : undefined,
      date: r.date || undefined,
      asin: r.asin,
      sourceName: r.name || "Amazon customer",
      sourceUrl: item.reviewUrl || item.url || undefined,
      identifierType: "asin",
      identifierValue: r.asin,
    };

    if (isFirstForAsin) {
      row.create = {
        identifierType: "asin",
        identifierValue: r.asin,
        name: item.title,
        brand: item.brand || "Not stated",
        category: CATEGORY,
        summary: item.title.slice(0, 300),
        priceAmountCents: priceCents(item.price),
        priceCurrency: priceCents(item.price) !== undefined ? "USD" : undefined,
        availabilityCountry: item.url?.includes("amazon.com") ? "US" : undefined,
        retailerRatingAverage: item.rating ? Number(item.rating) : undefined,
        retailerRatingCount: item.totalReviews ? Number(item.totalReviews) : undefined,
        retailerRatingSource: "Amazon",
        images: item.image ? [{ url: item.image, kind: "official" }] : undefined,
      };
    }

    rows.push(row);
  }

  console.error(
    `Built ${rows.length} rows (skipped ${skippedNoItem} with no matching item, ${skippedEmptyText} with empty review text).`,
  );

  if (dryRun) {
    console.log(JSON.stringify({ dryRun: true, reviewsRead: limited.length, rowsBuilt: rows.length }, null, 2));
    return;
  }

  const runIds: string[] = [];
  const totals = { processed: 0, staged: 0, duplicate: 0, failed: 0 };
  for (let i = 0; i < rows.length; i += batchSize) {
    const batch = rows.slice(i, i + batchSize);
    const summary = await stageRetailRows({
      source: PROVIDER,
      datasetId: HANDLE,
      config: "20191226",
      rows: batch,
      confirmLargeImport,
    });
    runIds.push(summary.runId);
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
