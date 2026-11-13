import "dotenv/config";
import { readdirSync, readFileSync } from "fs";
import path from "path";
import { gunzipSync } from "zlib";
import { prisma, inBatches } from "../lib/db";
import { stageRetailRows, type RetailRow } from "../lib/datasets/stageRetailRows";
import { publishEligibleRecords } from "../lib/datasets/publish";
import { mapAmazonRowToRetailRow } from "../lib/datasets/amazonReviews2023";
import { toJoinedRows, type CuratedProduct } from "../lib/datasets/amazonCurated";
import { refreshProductEligibility } from "../lib/catalog/refreshEligibility";

/**
 * Loads the committed curated Amazon Reviews 2023 snapshot (data/curated/amazon-2023/,
 * built by scripts/build-amazon-curated.ts) into the database through the same staging and
 * publish pipeline as scripts/import-amazon-reviews-2023.ts, under the same
 * "amazon_reviews_2023" SourceRule and license position (local, non-commercial; see
 * DECISIONS.md). Every product in the snapshot has a USD price, a real photo, and at least
 * 5 real text reviews. Idempotent: re-running skips rows already staged or published.
 *
 * Usage:
 *   npm run import:amazon-curated -- --dry-run
 *   npm run import:amazon-curated -- [--category headphones] [--publish]
 *   npm run import:amazon-curated -- --publish-only   (rows already staged; skip staging)
 */

const PROVIDER = "amazon_reviews_2023";
const DATASET_ID = "McAuley-Lab/Amazon-Reviews-2023";
const DATA_DIR = path.join(process.cwd(), "data", "curated", "amazon-2023");
const STAGE_BATCH = 500;
const PUBLISH_BATCH = 2000;

function readCuratedFile(file: string): CuratedProduct[] {
  return gunzipSync(readFileSync(path.join(DATA_DIR, file)))
    .toString("utf-8")
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line) as CuratedProduct);
}

async function ensureSourceRule(): Promise<void> {
  // Create-only: an operator who deliberately turned this source off keeps it off.
  const existing = await prisma.sourceRule.findUnique({ where: { provider: PROVIDER } });
  if (existing) {
    if (!existing.storageAllowed || !existing.displayAllowed) {
      console.warn(`SourceRule "${PROVIDER}" blocks storage or display; staging/publishing will be refused.`);
    }
    return;
  }
  console.warn(`Creating SourceRule "${PROVIDER}" (local, non-commercial dev use only; see DECISIONS.md).`);
  await prisma.sourceRule.create({
    data: {
      provider: PROVIDER,
      storageAllowed: true,
      displayAllowed: true,
      aiProcessingAllowed: true,
      retentionNote:
        "Local, non-commercial class-project dev import only. No formal data license exists for " +
        "Amazon Reviews 2023 (McAuley-Lab). See DECISIONS.md.",
      refreshNote: "Curated snapshot in data/curated/amazon-2023/, rebuilt by scripts/build-amazon-curated.ts.",
      deletionNote: "Set all three booleans to false, then delete Review rows where sourceProvider='amazon_reviews_2023'.",
    },
  });
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const publishOnly = args.includes("--publish-only");
  const publish = publishOnly || args.includes("--publish");
  const categoryIdx = args.indexOf("--category");
  const onlyCategory = categoryIdx >= 0 ? args[categoryIdx + 1] : undefined;

  const files = readdirSync(DATA_DIR)
    .filter((f) => f.endsWith(".jsonl.gz"))
    .filter((f) => !onlyCategory || f === `${onlyCategory}.jsonl.gz`);
  if (files.length === 0) throw new Error(`No curated files found in ${DATA_DIR}${onlyCategory ? ` for "${onlyCategory}"` : ""}`);

  if (!dryRun) await ensureSourceRule();

  let rowIndex = 0;
  const asins: string[] = [];
  const report: Record<string, { products: number; rows: number; skipped: number; staged: number; duplicate: number; failed: number }> = {};
  for (const file of files) {
    const products = readCuratedFile(file);
    const site = file.replace(/\.jsonl\.gz$/, "");
    const rows: RetailRow[] = [];
    let skipped = 0;
    for (const product of products) {
      asins.push(product.meta.parent_asin);
      toJoinedRows(product).forEach((joined, i) => {
        const mapped = mapAmazonRowToRetailRow(joined, rowIndex++, product.amazonCategory, i === 0, product.siteCategory);
        if (mapped.row) rows.push(mapped.row);
        else skipped++;
      });
    }
    const entry = { products: products.length, rows: rows.length, skipped, staged: 0, duplicate: 0, failed: 0 };
    report[site] = entry;
    if (dryRun || publishOnly) continue;

    for (let i = 0; i < rows.length; i += STAGE_BATCH) {
      const summary = await stageRetailRows({
        source: PROVIDER,
        datasetId: DATASET_ID,
        config: `curated/${site}`,
        rows: rows.slice(i, i + STAGE_BATCH),
      });
      entry.staged += summary.staged;
      entry.duplicate += summary.duplicate;
      entry.failed += summary.failed;
    }
    console.error(`${site}: ${JSON.stringify(entry)}`);
  }

  const publishTotals = { published: 0, alreadyPublished: 0, needsReview: 0 };
  if (publish && !dryRun) {
    // One publish loop per category, run in parallel: each category's rows (and products)
    // are disjoint, so the loops never race on the same row. Publishing is one row at a
    // time with several DB round trips each, so this is network-bound and parallelizes well.
    await Promise.all(
      Object.keys(report).map(async (site) => {
        // Loop until a pass makes no progress: needsReview rows stay unpublished by design
        // and would otherwise be re-considered forever.
        for (;;) {
          const s = await publishEligibleRecords(PROVIDER, { limit: PUBLISH_BATCH, config: `curated/${site}` });
          if (s.blocked) throw new Error(s.blockedReason);
          publishTotals.published += s.published;
          publishTotals.alreadyPublished += s.alreadyPublished;
          publishTotals.needsReview += s.published + s.alreadyPublished === 0 ? s.needsReview : 0;
          console.error(`${site} publish pass: ${JSON.stringify({ considered: s.considered, published: s.published, alreadyPublished: s.alreadyPublished })}`);
          if (s.published + s.alreadyPublished === 0) break;
        }
      }),
    );

    // The shared gate (lib/matching/eligibility.ts) reads a stored qualifying-review count;
    // recompute it for these products or they stay hidden even with their new reviews.
    const ids = await inBatches(asins, (chunk) =>
      prisma.productIdentifier.findMany({ where: { type: "asin", value: { in: chunk } }, select: { productId: true } }),
    );
    const refresh = await refreshProductEligibility({ productIds: [...new Set(ids.map((r) => r.productId))] });
    console.error(`eligibility refresh: ${JSON.stringify(refresh)}`);
  }

  console.log(JSON.stringify({ dryRun, publish, categories: report, publishTotals }, null, 2));
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? (error.stack ?? error.message) : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
