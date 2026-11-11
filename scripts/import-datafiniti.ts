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
 * Local-only importer for datafiniti/amazon-and-best-buy-electronics (CC BY-NC-SA 4.0,
 * explicitly a promotional sample of Datafiniti's paid Product Database, covering real
 * amazon.com/bestbuy.com/walmart.com electronics listings and reviews). See
 * scripts/kaggle-sales-import/README.md for the license writeup; this project treats its
 * NC term as satisfied by staying a non-commercial local build, same as the other
 * NC-licensed source (karkavelrajaj).
 *
 * Each CSV row is already one review (the file is denormalized: product fields repeat for
 * every review of that product), so there is no separate items/reviews join needed here.
 *
 * Usage:
 *   npm run import:datafiniti -- --limit 500 --dry-run
 *   npm run import:datafiniti -- --limit 500 --batch-size 50
 *   npm run import:datafiniti -- --limit 500 --publish
 */

const HANDLE = "datafiniti/amazon-and-best-buy-electronics";
const PROVIDER = "datafiniti_electronics";
const CATEGORY = "electronics";
const CSV_FILE = "DatafinitiElectronicsProductData.csv";
const US_DOMAINS = ["amazon.com", "walmart.com", "bestbuy.com"];

interface DatafinitiRow {
  id: string;
  asins: string;
  brand: string;
  categories: string;
  primaryCategories: string;
  dateAdded: string;
  dateUpdated: string;
  ean: string;
  imageURLs: string;
  manufacturer: string;
  name: string;
  "reviews.date": string;
  "reviews.doRecommend": string;
  "reviews.numHelpful": string;
  "reviews.rating": string;
  "reviews.sourceURLs": string;
  "reviews.text": string;
  "reviews.title": string;
  "reviews.username": string;
  sourceURLs: string;
  upc: string;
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

function isUsSourced(sourceURLs: string | undefined): boolean {
  if (!sourceURLs) return false;
  return US_DOMAINS.some((domain) => sourceURLs.includes(domain));
}

function firstValue(csv: string | undefined): string | undefined {
  const first = csv?.split(",")[0]?.trim();
  return first || undefined;
}

function syntheticReviewId(id: string, username: string, date: string, text: string): string {
  return createHash("sha256").update(`${id}|${username}|${date}|${text}`).digest("hex").slice(0, 24);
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
      "LOCAL, NON-COMMERCIAL DEV USE ONLY (dataset license: CC BY-NC-SA 4.0, explicitly a " +
      "promotional sample of Datafiniti's paid Product Database). NC terms are satisfied by " +
      "staying a non-commercial local build; flip these to false before any public/commercial " +
      "deployment.",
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
          "Local, non-commercial class-project dev import only (dataset license: CC BY-NC-SA 4.0, " +
          "a promotional sample of Datafiniti's paid product). Not cleared for public/commercial " +
          "deployment. See DECISIONS.md.",
        refreshNote: "Static CSV sample via kagglehub. Re-run to re-check for new rows; deduped by review content hash.",
        deletionNote:
          "To remove: set all three SourceRule booleans to false, then delete Review rows where " +
          "sourceProvider='datafiniti_electronics' and any Product rows only reachable via that source's asin/ean identifiers.",
      },
      update: { storageAllowed: true, displayAllowed: true, aiProcessingAllowed: true },
    });
  }

  console.error(`Resolving ${HANDLE} via kagglehub (reuses local cache if already downloaded)...`);
  const dir = resolveKaggleDatasetDir(HANDLE);
  console.error(`Dataset dir: ${dir}`);

  const csv = readFileSync(path.join(dir, CSV_FILE), "utf-8");
  const allRows = parse(csv, { columns: true, skip_empty_lines: true }) as DatafinitiRow[];
  console.error(`Read ${allRows.length} rows; processing up to ${limit}.`);

  const limited = allRows.slice(0, limit);
  const rows: RetailRow[] = [];
  const firstRowForListing = new Set<string>();
  let skippedNoIdentifier = 0;
  let skippedEmptyText = 0;
  let skippedNotUs = 0;

  for (const r of limited) {
    const identifierValue = firstValue(r.asins) ?? firstValue(r.ean);
    const identifierType = firstValue(r.asins) ? "asin" : "ean";
    if (!identifierValue) {
      skippedNoIdentifier++;
      continue;
    }
    if (!isUsSourced(r.sourceURLs || r["reviews.sourceURLs"])) {
      skippedNotUs++;
      continue;
    }
    const text = (r["reviews.text"] ?? "").trim();
    if (!text) {
      skippedEmptyText++;
      continue;
    }

    const isFirstForListing = !firstRowForListing.has(identifierValue);
    firstRowForListing.add(identifierValue);

    const row: RetailRow = {
      rowIndex: rows.length,
      externalReviewId: syntheticReviewId(r.id, r["reviews.username"], r["reviews.date"], text),
      text,
      rating: r["reviews.rating"] ? Number(r["reviews.rating"]) : undefined,
      ratingScale: r["reviews.rating"] ? 5 : undefined,
      date: r["reviews.date"] || undefined,
      sourceName: r["reviews.username"] || "Verified customer",
      sourceUrl: firstValue(r["reviews.sourceURLs"]) ?? firstValue(r.sourceURLs),
      identifierType,
      identifierValue,
    };

    if (isFirstForListing) {
      row.create = {
        identifierType,
        identifierValue,
        name: r.name,
        brand: r.brand || r.manufacturer || "Not stated",
        category: CATEGORY,
        summary: r.name.slice(0, 300),
        // No price column in this dataset: priceAmountCents stays unset, "Price
        // unavailable" renders honestly rather than guessing.
        availabilityCountry: "US",
        retailerRatingSource: undefined, // no distinct retailer-aggregate column here, only per-review ratings
        images: firstValue(r.imageURLs) ? [{ url: firstValue(r.imageURLs)!, kind: "official" }] : undefined,
      };
    }

    rows.push(row);
  }

  console.error(
    `Built ${rows.length} rows (skipped ${skippedNoIdentifier} with no identifier, ${skippedNotUs} not US-sourced, ${skippedEmptyText} with empty review text).`,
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
      config: "v1",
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
