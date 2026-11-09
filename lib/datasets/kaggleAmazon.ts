import { prisma } from "@/lib/db";
import { z } from "zod";

/**
 * Receiving end for the Kaggle "Amazon US Customer Reviews" cloud worker
 * (workers/kaggle-amazon-import/). The worker downloads via kagglehub and parses
 * incrementally in its own process (Python is justified there, and only there: kagglehub
 * is Python-only, and this stays out of the main Next.js app's dependency tree per
 * CLAUDE.md's "keep dependencies lean" rule). This module is the Node side: it validates
 * batches the worker POSTs, enforces the same SourceRule storage gate and safety ceiling
 * used elsewhere in this project, and stages rows into DatasetImportRecord. It never
 * downloads anything itself and never calls kagglehub.
 *
 * Research finding (see DECISIONS.md for full citations, checked live, Nov 2026): the
 * Kaggle listing named in the brief could not be located by search, so its own license
 * field could not be read. More importantly, the underlying official source this kind of
 * dataset is drawn from (Amazon's "Amazon Customer Reviews Dataset", distributed via the
 * amazon-reviews-pds S3 bucket under AWS Open Data) has a Hugging Face mirror now marked
 * "defunct and no longer accessible due to the decision of data providers" — i.e. the
 * original rightsholder's own account states they withdrew access. A Kaggle re-upload does
 * not grant new rights the withdrawn original no longer carries. This project therefore
 * sets storageAllowed=false here, stricter than the IMDb dataset (which at least has a
 * live, citation-only-restricted source): only a dry run (which persists nothing) is
 * permitted, so the pipeline is genuinely demonstrable without storing anything from a
 * source this project could not clear.
 */

export const KAGGLE_AMAZON_SOURCE_ID = "amazon_kaggle";
export const KAGGLE_DATASET_HANDLE = "cynthiarempel/amazon-us-customer-reviews-dataset";

export const KAGGLE_AMAZON_INFO = {
  id: KAGGLE_AMAZON_SOURCE_ID,
  label: "Amazon US Customer Reviews (Kaggle mirror, via cloud kagglehub worker)",
  kaggleHandle: KAGGLE_DATASET_HANDLE,
  statusNote:
    "Verified 2026-11-07: this project's web search could not locate the Kaggle listing " +
    "itself, so its stated license field is unconfirmed. The underlying official dataset " +
    "this kind of mirror is typically drawn from (Amazon's own \"Amazon Customer Reviews " +
    "Dataset\", amazon-reviews-pds on AWS Open Data) has a Hugging Face copy explicitly " +
    "marked defunct, \"no longer accessible due to the decision of data providers\" — " +
    "the original source's own account reports it was withdrawn. A Kaggle mirror does not " +
    "grant redistribution rights the withdrawn original no longer carries. Disabled for " +
    "storage and display/AI processing; only --dry-run (which persists nothing) is " +
    "permitted, to demonstrate the pipeline without storing unverified content.",
} as const;

export class KaggleAmazonDisabledError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "KaggleAmazonDisabledError";
  }
}

export class KaggleAmazonConcurrentImportError extends Error {
  constructor(sourceRef: string) {
    super(`An import for "${sourceRef}" is already running. Wait for it to finish.`);
    this.name = "KaggleAmazonConcurrentImportError";
  }
}

export const DEFAULT_LIMIT = 50;
export const SAFETY_CEILING = 5000;

const KaggleAmazonRowSchema = z.object({
  rowIndex: z.number().int().nonnegative(),
  externalReviewId: z.string().optional(),
  asin: z.string().optional(),
  productTitle: z.string().optional(),
  category: z.string().optional(),
  rating: z.number().optional(),
  ratingScale: z.number().optional(),
  text: z.string(),
  date: z.string().optional(),
  helpfulVotes: z.number().optional(),
  totalVotes: z.number().optional(),
  imageUrls: z.array(z.string()).optional(),
});
export type KaggleAmazonRow = z.infer<typeof KaggleAmazonRowSchema>;

export const KaggleAmazonBatchSchema = z.object({
  file: z.string().min(1),
  rows: z.array(KaggleAmazonRowSchema).min(1),
  dryRun: z.boolean().optional(),
  confirmLargeImport: z.boolean().optional(),
});
export type KaggleAmazonIngestOptions = z.infer<typeof KaggleAmazonBatchSchema>;

function normalizeWords(s: string): Set<string> {
  return new Set(
    s
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter(Boolean),
  );
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const w of a) if (b.has(w)) intersection++;
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

/** Threshold below which a title match is not reported at all, rather than attached as a
 * low-confidence guess: an uncertain match must be flagged, never silently merged. */
const MATCH_THRESHOLD = 0.5;

/**
 * Best-effort product association by word-overlap between a Kaggle row's product title
 * and this app's own catalog (brand + name). This project's fictional sample catalog has
 * no real ASINs, so a real Amazon dataset is expected to score 0 matches against it; the
 * capability is built and tested, not populated with a fabricated match.
 */
export async function matchProductByTitle(
  title: string | undefined,
): Promise<{ slug: string; confidence: number } | null> {
  if (!title) return null;
  const products = await prisma.product.findMany({ select: { slug: true, name: true, brand: true } });
  const titleWords = normalizeWords(title);
  let best: { slug: string; confidence: number } | null = null;
  for (const p of products) {
    const score = jaccard(titleWords, normalizeWords(`${p.brand} ${p.name}`));
    if (score >= MATCH_THRESHOLD && (!best || score > best.confidence)) {
      best = { slug: p.slug, confidence: score };
    }
  }
  return best;
}

export interface KaggleAmazonIngestCounts {
  processed: number;
  imported: number;
  skipped: number;
  duplicate: number;
  failed: number;
  matched: number;
}

export interface KaggleAmazonIngestSummary extends KaggleAmazonIngestCounts {
  runId: string;
  status: "success" | "partial" | "failed";
  dryRun: boolean;
  sourceRef: string;
}

/**
 * Validates and stages a batch of already-normalized rows the cloud worker POSTs. Never
 * creates a live Product/Review: rows land only in DatasetImportRecord (research-staging),
 * exactly like the other disabled/uncertain dataset sources, so this cannot accidentally
 * surface on a product page regardless of the (currently nonexistent) display-layer gate
 * for SourceRule.displayAllowed — see DECISIONS.md for that known gap elsewhere in
 * this project. A later, separate, explicit promotion step would be needed to turn a
 * matched row into a real Review, and only once SourceRule.displayAllowed is confirmed
 * true for this source.
 */
export async function ingestKaggleAmazonBatch(
  options: KaggleAmazonIngestOptions,
): Promise<KaggleAmazonIngestSummary> {
  const rule = await prisma.sourceRule.findUnique({ where: { provider: KAGGLE_AMAZON_SOURCE_ID } });
  if (rule && !rule.storageAllowed && !options.dryRun) {
    throw new KaggleAmazonDisabledError(
      `Storage of "${KAGGLE_AMAZON_SOURCE_ID}" content is not permitted by its SourceRule. ` +
        `Dry-run is still allowed to validate the pipeline without persisting anything. See /admin and DECISIONS.md.`,
    );
  }

  if (options.rows.length > SAFETY_CEILING && !options.confirmLargeImport) {
    throw new Error(
      `Batch of ${options.rows.length} rows exceeds the safety ceiling of ${SAFETY_CEILING}. ` +
        `Pass confirmLargeImport to proceed anyway.`,
    );
  }

  const sourceRef = `${KAGGLE_DATASET_HANDLE}/${options.file}`;

  if (!options.dryRun) {
    const inFlight = await prisma.ingestionRun.findFirst({
      where: { adapter: `dataset:${KAGGLE_AMAZON_SOURCE_ID}`, sourceRef, status: "running" },
    });
    if (inFlight) throw new KaggleAmazonConcurrentImportError(sourceRef);
  }

  const run = options.dryRun
    ? null
    : await prisma.ingestionRun.create({
        data: {
          adapter: `dataset:${KAGGLE_AMAZON_SOURCE_ID}`,
          status: "running",
          itemsFound: options.rows.length,
          sourceRef,
        },
      });

  const counts: KaggleAmazonIngestCounts = {
    processed: 0,
    imported: 0,
    skipped: 0,
    duplicate: 0,
    failed: 0,
    matched: 0,
  };

  for (const row of options.rows) {
    counts.processed++;
    if (!row.text || row.text.trim().length === 0) {
      counts.skipped++;
      continue;
    }

    const externalId = `${KAGGLE_AMAZON_SOURCE_ID}:${KAGGLE_DATASET_HANDLE}:${options.file}:${row.externalReviewId ?? row.rowIndex}`;

    if (options.dryRun) {
      counts.imported++; // "would import"
      const match = await matchProductByTitle(row.productTitle);
      if (match) counts.matched++;
      continue;
    }

    try {
      const existing = await prisma.datasetImportRecord.findUnique({ where: { externalId } });
      if (existing) {
        counts.duplicate++;
        continue;
      }

      const match = await matchProductByTitle(row.productTitle);
      if (match) counts.matched++;

      await prisma.datasetImportRecord.create({
        data: {
          source: KAGGLE_AMAZON_SOURCE_ID,
          datasetId: KAGGLE_DATASET_HANDLE,
          config: options.file,
          split: "full",
          rowIndex: row.rowIndex,
          externalId,
          payloadJson: JSON.stringify(row),
          productSlug: match?.slug,
          matchConfidence: match?.confidence,
        },
      });
      counts.imported++;
    } catch (error) {
      counts.failed++;
      if (run) {
        await prisma.ingestionIssue.create({
          data: {
            ingestionRunId: run.id,
            type: "validation_error",
            message: error instanceof Error ? error.message : String(error),
            rawPayload: JSON.stringify(row),
          },
        });
      }
    }
  }

  const problems = counts.skipped + counts.failed;
  const status: KaggleAmazonIngestSummary["status"] =
    counts.processed > 0 && problems === counts.processed ? "failed" : counts.failed > 0 ? "partial" : "success";

  if (run) {
    await prisma.ingestionRun.update({
      where: { id: run.id },
      data: {
        status,
        finishedAt: new Date(),
        itemsImported: counts.imported,
        itemsDuplicate: counts.duplicate,
        itemsUnmatched: problems,
      },
    });
  }

  return { runId: run?.id ?? "dry-run", status, dryRun: Boolean(options.dryRun), sourceRef, ...counts };
}

/** Next unimported row index for `file`, so a stateless cloud worker can resume without
 * relying on local disk. Honest limitation: since storageAllowed is currently false, a real
 * (non-dry-run) run cannot persist rows at all yet, so this will always return 0 until a
 * human confirms rights and flips the SourceRule; see DECISIONS.md. */
export async function getKaggleAmazonResumeOffset(file: string): Promise<number> {
  const last = await prisma.datasetImportRecord.findFirst({
    where: { source: KAGGLE_AMAZON_SOURCE_ID, datasetId: KAGGLE_DATASET_HANDLE, config: file },
    orderBy: { rowIndex: "desc" },
    select: { rowIndex: true },
  });
  return last ? last.rowIndex + 1 : 0;
}

export async function getKaggleAmazonStatus(file?: string) {
  const [rule, runs, recordCount, matchedCount, resumeOffset] = await Promise.all([
    prisma.sourceRule.findUnique({ where: { provider: KAGGLE_AMAZON_SOURCE_ID } }),
    prisma.ingestionRun.findMany({
      where: { adapter: `dataset:${KAGGLE_AMAZON_SOURCE_ID}` },
      orderBy: { startedAt: "desc" },
      take: 5,
    }),
    prisma.datasetImportRecord.count({ where: { source: KAGGLE_AMAZON_SOURCE_ID } }),
    prisma.datasetImportRecord.count({
      where: { source: KAGGLE_AMAZON_SOURCE_ID, matchConfidence: { not: null } },
    }),
    file ? getKaggleAmazonResumeOffset(file) : Promise.resolve(null),
  ]);
  return { info: KAGGLE_AMAZON_INFO, rule, runs, recordCount, matchedCount, resumeOffset };
}
