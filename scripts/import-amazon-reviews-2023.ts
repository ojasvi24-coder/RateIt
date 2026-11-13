import "dotenv/config";
import { prisma } from "../lib/db";
import { stageRetailRows, type RetailRow } from "../lib/datasets/stageRetailRows";
import { publishEligibleRecords } from "../lib/datasets/publish";
import {
  AMAZON_CATEGORY_MAP,
  mapAmazonRowToRetailRow,
  streamAmazonCategory,
  type AmazonSkipReason,
} from "../lib/datasets/amazonReviews2023";

/**
 * Local, non-commercial importer for McAuley-Lab's Amazon Reviews 2023
 * (mcauleylab.ucsd.edu, see amazon-reviews-2023.github.io). No formal data license exists
 * anywhere (the official site has none, the GitHub repo's MIT license covers code/scripts
 * only, the Hugging Face card has no license field). Treated under this project's
 * established precedent for sources in exactly this position (grikomsn_cellphones,
 * walmart_promptcloud, datafiniti_electronics): local, non-commercial dev use only. See
 * DECISIONS.md for the full writeup.
 *
 * Applies a strict price+image gate (lib/datasets/strictPublishGate.ts) before creating any
 * product from this source, per the founder's decision that the brief's "every displayed
 * product needs a verified price and image" applies to new imports, not the existing
 * catalog. Real coverage, measured 2026-11-13 against live data (300-row samples): price
 * present for 19.3% of All_Beauty, 45.7% of Electronics, 53.0% of Video_Games, 13.7% of
 * Amazon_Fashion; images present for 100% of all four. Expect most candidate rows to be
 * skipped on price, not image; this is reported honestly, not hidden.
 *
 * Usage:
 *   npm run import:amazon2023 -- --category Electronics --limit 300 --dry-run
 *   npm run import:amazon2023 -- --category Electronics --limit 300 --batch-size 50
 *   npm run import:amazon2023 -- --category Electronics --limit 300 --publish
 *
 * --category must be one of: Electronics, Video_Games, All_Beauty, Amazon_Fashion,
 * Home_and_Kitchen (the real identifiers this project has mapped to a CategoryId so far;
 * see lib/datasets/amazonReviews2023.ts's AMAZON_CATEGORY_MAP).
 */

const PROVIDER = "amazon_reviews_2023";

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

async function main(): Promise<void> {
  const flags = parseFlags(process.argv.slice(2));

  if (flags.help) {
    console.log(
      "Usage: npm run import:amazon2023 -- --category <name> [--limit N] [--meta-prefix-limit N] " +
        "[--batch-size N] [--dry-run] [--confirm-large-import] [--publish]\n\n" +
        `Valid --category values: ${Object.keys(AMAZON_CATEGORY_MAP).join(", ")}`,
    );
    return;
  }

  const category = typeof flags.category === "string" ? flags.category : undefined;
  if (!category || !AMAZON_CATEGORY_MAP[category]) {
    throw new Error(
      `--category is required and must be one of: ${Object.keys(AMAZON_CATEGORY_MAP).join(", ")}. ` +
        "Run with --help for usage.",
    );
  }

  const limit = flags.limit ? Number(flags.limit) : 300;
  const metaPrefixLimit = flags["meta-prefix-limit"] ? Number(flags["meta-prefix-limit"]) : 20000;
  const batchSize = flags["batch-size"] ? Number(flags["batch-size"]) : 50;
  const dryRun = Boolean(flags["dry-run"]);
  const confirmLargeImport = Boolean(flags["confirm-large-import"]);
  const publish = Boolean(flags.publish);

  console.warn(
    `Upserting SourceRule "${PROVIDER}": storageAllowed/displayAllowed/aiProcessingAllowed = true.\n` +
      "LOCAL, NON-COMMERCIAL DEV USE ONLY. Amazon Reviews 2023 (McAuley-Lab) has no formal data " +
      "license anywhere: the official site has none, its GitHub repo's MIT license covers code " +
      "only, and the Hugging Face card has no license field. Flip these to false before any " +
      "public/commercial deployment, pending real clearance.",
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
          "Local, non-commercial class-project dev import only. No formal data license exists " +
          "for Amazon Reviews 2023 (McAuley-Lab); treated the same as this project's other " +
          "not-fully-rights-clear sources, acceptable for non-commercial demo use only. See " +
          "DECISIONS.md.",
        refreshNote:
          "Bounded-prefix streaming join of review_categories/<Category>.jsonl.gz and " +
          "meta_categories/meta_<Category>.jsonl.gz by parent_asin, direct from " +
          "mcauleylab.ucsd.edu. Re-run with a higher --meta-prefix-limit or --limit for more " +
          "coverage; deduped by (asin, timestamp)-derived externalReviewId.",
        deletionNote:
          "To remove: set all three SourceRule booleans to false, then delete Review rows " +
          "where sourceProvider='amazon_reviews_2023' and any Product rows only reachable via " +
          "their 'asin' identifiers from this source.",
      },
      update: { storageAllowed: true, displayAllowed: true, aiProcessingAllowed: true },
    });
  }

  console.error(`Streaming category "${category}" (meta prefix ${metaPrefixLimit}, target ${limit} reviews)...`);
  const streamResult = await streamAmazonCategory(category, { metaPrefixLimit, reviewLimit: limit });
  console.error(
    `Scanned ${streamResult.metaRowsScanned} meta rows and ${streamResult.reviewRowsScanned} review rows; ` +
      `${streamResult.reviewRowsSkippedNoMetaMatch} reviews skipped for no meta match in the prefix window.`,
  );

  const rows: RetailRow[] = [];
  const firstForListing = new Set<string>();
  const skipCounts: Record<AmazonSkipReason, number> = {
    no_meta_match_in_prefix: streamResult.reviewRowsSkippedNoMetaMatch,
    no_positive_price: 0,
    no_real_image: 0,
    unmapped_category: 0,
    empty_text: 0,
  };

  for (const joined of streamResult.rows) {
    const isFirst = !firstForListing.has(joined.review.parent_asin);
    firstForListing.add(joined.review.parent_asin);
    const mapped = mapAmazonRowToRetailRow(joined, rows.length, category, isFirst);
    if (!mapped.row) {
      if (mapped.skipReason) skipCounts[mapped.skipReason]++;
      continue;
    }
    rows.push(mapped.row);
  }

  console.error(`Built ${rows.length} rows. Skip reasons: ${JSON.stringify(skipCounts)}`);

  if (dryRun) {
    console.log(
      JSON.stringify(
        { dryRun: true, category, candidateRows: streamResult.rows.length, rowsBuilt: rows.length, skipCounts },
        null,
        2,
      ),
    );
    return;
  }

  const totals = { processed: 0, staged: 0, duplicate: 0, failed: 0 };
  for (let i = 0; i < rows.length; i += batchSize) {
    const batch = rows.slice(i, i + batchSize);
    const summary = await stageRetailRows({
      source: PROVIDER,
      datasetId: "McAuley-Lab/Amazon-Reviews-2023",
      config: category,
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

  console.log(JSON.stringify({ category, skipCounts, ...totals, publishSummary }, null, 2));
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? (error.stack ?? error.message) : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
