import { prisma } from "@/lib/db";
import { z } from "zod";

/**
 * Generic staging for the three real, local, non-commercial retail review datasets
 * (grikomsn_cellphones, walmart_promptcloud, datafiniti_electronics). Shares the same
 * mechanics as lib/datasets/kaggleAmazon.ts (SourceRule storage gate, safety ceiling,
 * per-sourceRef concurrency guard, dedup by externalId) but parameterized by source
 * instead of hardcoded to one dataset, since all three follow the same shape: validate,
 * stage into DatasetImportRecord, and leave actual product creation/matching to
 * lib/datasets/publish.ts's identifier-based find-or-create at publish time.
 */

export const RETAIL_SAFETY_CEILING = 5000;

const RetailCreateSchema = z.object({
  identifierType: z.string(),
  identifierValue: z.string(),
  name: z.string(),
  brand: z.string(),
  category: z.string(),
  /** One level finer than category. Only set when a source's own real taxonomy gives a
   * value; never inferred or guessed. */
  subcategory: z.string().optional(),
  summary: z.string(),
  priceAmountCents: z.number().int().optional(),
  priceCurrency: z.string().optional(),
  /** A secondary, human-readable price label, e.g. "Listed price as of 2023 (Amazon
   * Reviews 2023 dataset snapshot)". Never the primary displayed price; see
   * lib/formatPrice.ts. */
  priceText: z.string().optional(),
  /** ISO date string. For a historical dataset snapshot, a fixed, documented date, never
   * the import's own wall-clock time, which would overstate the price's freshness. */
  priceObservedAt: z.string().optional(),
  availabilityCountry: z.string().optional(),
  retailerRatingAverage: z.number().optional(),
  retailerRatingCount: z.number().optional(),
  retailerRatingSource: z.string().optional(),
  images: z.array(z.object({ url: z.string().url(), kind: z.string().optional() })).optional(),
  /** Factual attributes from the source's own metadata (for example "Item model number").
   * Never inferred. Shown in the comparison's specs rows. */
  specs: z.record(z.string(), z.string()).optional(),
});

const RetailRowSchema = z.object({
  rowIndex: z.number().int().nonnegative(),
  externalReviewId: z.string().min(1),
  text: z.string(),
  rating: z.number().optional(),
  ratingScale: z.number().optional(),
  date: z.string().optional(),
  asin: z.string().optional(),
  sourceName: z.string().optional(),
  sourceUrl: z.string().optional(),
  identifierType: z.string().optional(),
  identifierValue: z.string().optional(),
  /** Real signals only, from sources that actually carry them. See
   * lib/matching/reviewQuality.ts and lib/datasets/publish.ts's QUALITY_SCORED_SOURCES. */
  verifiedPurchase: z.boolean().optional(),
  helpfulVotes: z.number().int().optional(),
  create: RetailCreateSchema.optional(),
});
export type RetailRow = z.infer<typeof RetailRowSchema>;
export const RetailRowListSchema = z.array(RetailRowSchema).min(1);

export class RetailSourceDisabledError extends Error {
  constructor(source: string) {
    super(`Storage of "${source}" content is not permitted by its SourceRule. See /admin and DECISIONS.md.`);
    this.name = "RetailSourceDisabledError";
  }
}

export class RetailConcurrentImportError extends Error {
  constructor(sourceRef: string) {
    super(`An import for "${sourceRef}" is already running. Wait for it to finish.`);
    this.name = "RetailConcurrentImportError";
  }
}

export interface StageRetailRowsOptions {
  source: string;
  datasetId: string;
  config: string;
  rows: RetailRow[];
  dryRun?: boolean;
  confirmLargeImport?: boolean;
}

export interface StageRetailRowsSummary {
  runId: string;
  status: "success" | "partial" | "failed";
  processed: number;
  staged: number;
  duplicate: number;
  failed: number;
}

export async function stageRetailRows(options: StageRetailRowsOptions): Promise<StageRetailRowsSummary> {
  // Real validation, not just a type: catches a malformed row (e.g. a bad image URL)
  // before it reaches the database, same discipline as lib/ingestion's manual_import.
  RetailRowListSchema.parse(options.rows);

  const rule = await prisma.sourceRule.findUnique({ where: { provider: options.source } });
  if (rule && !rule.storageAllowed && !options.dryRun) {
    throw new RetailSourceDisabledError(options.source);
  }

  if (options.rows.length > RETAIL_SAFETY_CEILING && !options.confirmLargeImport) {
    throw new Error(
      `Batch of ${options.rows.length} rows exceeds the safety ceiling of ${RETAIL_SAFETY_CEILING}. ` +
        `Pass confirmLargeImport to proceed anyway.`,
    );
  }

  const sourceRef = `${options.datasetId}/${options.config}`;

  if (!options.dryRun) {
    const inFlight = await prisma.ingestionRun.findFirst({
      where: { adapter: `dataset:${options.source}`, sourceRef, status: "running" },
    });
    if (inFlight) throw new RetailConcurrentImportError(sourceRef);
  }

  const run = options.dryRun
    ? null
    : await prisma.ingestionRun.create({
        data: {
          adapter: `dataset:${options.source}`,
          status: "running",
          itemsFound: options.rows.length,
          sourceRef,
        },
      });

  let processed = 0;
  let staged = 0;
  let duplicate = 0;
  let failed = 0;

  // Batched: one query finds which rows are already staged, and the new ones go in with a
  // single insert. Row by row this cost two round trips per review, which is hours of
  // latency against a hosted database for a large import. skipDuplicates keeps it safe if a
  // concurrent run staged the same row between the check and the insert.
  const candidates: { row: RetailRow; externalId: string }[] = [];
  for (const row of options.rows) {
    processed++;
    if (!row.text || !row.text.trim()) {
      failed++;
      continue;
    }
    const externalId = `${options.source}:${options.datasetId}:${options.config}:${row.externalReviewId}`;
    if (options.dryRun) {
      staged++;
      continue;
    }
    candidates.push({ row, externalId });
  }

  if (candidates.length > 0) {
    try {
      const existing = new Set<string>();
      for (let i = 0; i < candidates.length; i += 400) {
        const found = await prisma.datasetImportRecord.findMany({
          where: { externalId: { in: candidates.slice(i, i + 400).map((c) => c.externalId) } },
          select: { externalId: true },
        });
        for (const f of found) existing.add(f.externalId);
      }
      const fresh = candidates.filter((c, index) => !existing.has(c.externalId) && candidates.findIndex((o) => o.externalId === c.externalId) === index);
      duplicate += candidates.length - fresh.length;
      for (let i = 0; i < fresh.length; i += 200) {
        const batch = fresh.slice(i, i + 200);
        const result = await prisma.datasetImportRecord.createMany({
          data: batch.map(({ row, externalId }) => ({
            source: options.source,
            datasetId: options.datasetId,
            config: options.config,
            split: "full",
            rowIndex: row.rowIndex,
            externalId,
            payloadJson: JSON.stringify(row),
          })),
          skipDuplicates: true,
        });
        staged += result.count;
        duplicate += batch.length - result.count;
      }
    } catch (error) {
      failed += candidates.length;
      if (run) {
        await prisma.ingestionIssue.create({
          data: {
            ingestionRunId: run.id,
            type: "validation_error",
            message: error instanceof Error ? error.message : String(error),
            rawPayload: JSON.stringify({ rows: candidates.length }),
          },
        });
      }
    }
  }

  const status: StageRetailRowsSummary["status"] =
    processed > 0 && failed === processed ? "failed" : failed > 0 ? "partial" : "success";

  if (run) {
    await prisma.ingestionRun.update({
      where: { id: run.id },
      data: {
        status,
        finishedAt: new Date(),
        itemsImported: staged,
        itemsDuplicate: duplicate,
        itemsUnmatched: failed,
      },
    });
  }

  return { runId: run?.id ?? "dry-run", status, processed, staged, duplicate, failed };
}
