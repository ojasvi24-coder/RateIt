import { prisma } from "@/lib/db";
import { streamRows } from "@/lib/datasets/huggingface";
import { getDatasetSource, type DatasetSourceId } from "@/lib/datasets/sources";

export class DatasetSourceDisabledError extends Error {
  constructor(sourceId: string, reason: string) {
    super(`Dataset source "${sourceId}" is disabled: ${reason}`);
    this.name = "DatasetSourceDisabledError";
  }
}

/** Hard ceiling on a single import run unless the caller explicitly confirms a larger one.
 * Prevents a mistyped --limit from launching an unbounded or enormous job by accident. */
export const DEFAULT_LIMIT = 50;
export const SAFETY_CEILING = 5000;

export interface DatasetImportOptions {
  source: DatasetSourceId;
  limit?: number;
  batchSize?: number;
  dryRun?: boolean;
  resume?: boolean;
  confirmLargeImport?: boolean;
  /** Called after each batch with cumulative counts, for CLI progress output. */
  onProgress?: (counts: ImportCounts) => void;
  /** Checked between batches; returning true stops after the current batch and persists
   * the checkpoint, so a SIGINT handler can request a graceful stop. */
  shouldStop?: () => boolean;
}

export interface ImportCounts {
  processed: number;
  imported: number;
  skipped: number;
  duplicate: number;
  failed: number;
}

export interface DatasetImportSummary extends ImportCounts {
  runId: string;
  status: "success" | "partial" | "failed" | "interrupted";
  source: DatasetSourceId;
  datasetId: string;
  config: string;
  split: string;
  startOffset: number;
  endOffset: number;
  dryRun: boolean;
}

function extractSentimentLabel(row: Record<string, unknown>): string | null {
  const raw = row.label;
  if (raw === 0) return "neg";
  if (raw === 1) return "pos";
  if (typeof raw === "string") return raw;
  return null;
}

export async function getCheckpoint(source: DatasetSourceId, datasetId: string, config: string, split: string) {
  return prisma.datasetImportCheckpoint.findUnique({
    where: { source_datasetId_config_split: { source, datasetId, config, split } },
  });
}

async function saveCheckpoint(
  source: DatasetSourceId,
  datasetId: string,
  config: string,
  split: string,
  lastOffset: number,
) {
  await prisma.datasetImportCheckpoint.upsert({
    where: { source_datasetId_config_split: { source, datasetId, config, split } },
    update: { lastOffset },
    create: { source, datasetId, config, split, lastOffset },
  });
}

/**
 * Streams up to `limit` rows from a dataset source, bounded-memory (one page at a time via
 * lib/datasets/huggingface's streamRows), batch-upserts them into DatasetImportRecord with
 * stable-id dedup, and tracks the run through the existing IngestionRun/IngestionIssue
 * models so it shows up in /admin alongside review imports. Honest resume: HF's /rows
 * endpoint is pure offset pagination, so resuming from a saved checkpoint genuinely skips
 * already-fetched rows rather than re-reading and re-discarding them.
 */
export async function runDatasetImport(options: DatasetImportOptions): Promise<DatasetImportSummary> {
  const sourceInfo = getDatasetSource(options.source);
  if (!sourceInfo.streamable) {
    throw new DatasetSourceDisabledError(options.source, sourceInfo.statusNote);
  }
  if (!sourceInfo.hfDatasetId || !sourceInfo.defaultConfig || !sourceInfo.defaultSplit) {
    throw new DatasetSourceDisabledError(options.source, "No dataset id/config/split configured.");
  }

  const rule = await prisma.sourceRule.findUnique({ where: { provider: options.source } });
  if (rule && !rule.storageAllowed && !options.dryRun) {
    throw new DatasetSourceDisabledError(
      options.source,
      `Storage is not permitted by its SourceRule (dry-run is still allowed to validate the pipeline).`,
    );
  }

  const limit = options.limit ?? DEFAULT_LIMIT;
  if (limit > SAFETY_CEILING && !options.confirmLargeImport) {
    throw new Error(
      `--limit ${limit} exceeds the safety ceiling of ${SAFETY_CEILING}. Pass --confirm-large-import to proceed anyway.`,
    );
  }
  const batchSize = Math.max(1, Math.min(options.batchSize ?? 50, limit));

  const { hfDatasetId: datasetId, defaultConfig: config, defaultSplit: split } = sourceInfo;

  let startOffset = 0;
  if (options.resume) {
    const checkpoint = await getCheckpoint(options.source, datasetId, config, split);
    startOffset = checkpoint?.lastOffset ?? 0;
  }

  const run = options.dryRun
    ? null
    : await prisma.ingestionRun.create({
        data: {
          adapter: `dataset:${options.source}`,
          status: "running",
          itemsFound: 0,
          sourceRef: `${datasetId}/${config}/${split} (offset ${startOffset})`,
        },
      });

  const counts: ImportCounts = { processed: 0, imported: 0, skipped: 0, duplicate: 0, failed: 0 };
  let offset = startOffset;
  let batch: { rowIndex: number; row: Record<string, unknown> }[] = [];
  let interrupted = false;

  async function flushBatch() {
    if (batch.length === 0) return;
    for (const { rowIndex, row } of batch) {
      counts.processed++;
      const externalId = `${options.source}:${datasetId}:${config}:${split}:${rowIndex}`;
      try {
        if (options.dryRun) {
          counts.imported++; // "would import"
          continue;
        }
        const existing = await prisma.datasetImportRecord.findUnique({ where: { externalId } });
        if (existing) {
          counts.duplicate++;
          continue;
        }
        await prisma.datasetImportRecord.create({
          data: {
            source: options.source,
            datasetId,
            config,
            split,
            rowIndex,
            externalId,
            payloadJson: JSON.stringify(row),
            sentimentLabel: sourceInfo.kind === "movie_sentiment" ? extractSentimentLabel(row) : null,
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
    offset = batch[batch.length - 1].rowIndex + 1;
    if (!options.dryRun) await saveCheckpoint(options.source, datasetId, config, split, offset);
    options.onProgress?.({ ...counts });
    batch = [];
  }

  try {
    for await (const item of streamRows(datasetId, config, split, startOffset, limit, batchSize)) {
      batch.push(item);
      if (batch.length >= batchSize) {
        await flushBatch();
        if (options.shouldStop?.()) {
          interrupted = true;
          break;
        }
      }
    }
    await flushBatch();
  } catch (error) {
    counts.failed++;
    if (run) {
      await prisma.ingestionRun.update({
        where: { id: run.id },
        data: {
          status: "failed",
          finishedAt: new Date(),
          itemsFound: counts.processed,
          itemsImported: counts.imported,
          itemsDuplicate: counts.duplicate,
          itemsUnmatched: counts.failed,
          errorMessage: error instanceof Error ? error.message : String(error),
        },
      });
    }
    return {
      runId: run?.id ?? "dry-run",
      status: "failed",
      source: options.source,
      datasetId,
      config,
      split,
      startOffset,
      endOffset: offset,
      dryRun: Boolean(options.dryRun),
      ...counts,
    };
  }

  const status: DatasetImportSummary["status"] = interrupted
    ? "interrupted"
    : counts.failed > 0
      ? "partial"
      : "success";

  if (run) {
    await prisma.ingestionRun.update({
      where: { id: run.id },
      data: {
        status: status === "interrupted" ? "partial" : status,
        finishedAt: new Date(),
        itemsFound: counts.processed,
        itemsImported: counts.imported,
        itemsDuplicate: counts.duplicate,
        itemsUnmatched: counts.failed,
        errorMessage: interrupted ? "Interrupted by request; checkpoint saved for --resume." : undefined,
      },
    });
  }

  return {
    runId: run?.id ?? "dry-run",
    status,
    source: options.source,
    datasetId,
    config,
    split,
    startOffset,
    endOffset: offset,
    dryRun: Boolean(options.dryRun),
    ...counts,
  };
}

export async function getDatasetImportStatus(source: DatasetSourceId) {
  const sourceInfo = getDatasetSource(source);
  const [runs, recordCount, checkpoint] = await Promise.all([
    prisma.ingestionRun.findMany({
      where: { adapter: `dataset:${source}` },
      orderBy: { startedAt: "desc" },
      take: 5,
    }),
    prisma.datasetImportRecord.count({ where: { source } }),
    sourceInfo.hfDatasetId && sourceInfo.defaultConfig && sourceInfo.defaultSplit
      ? getCheckpoint(source, sourceInfo.hfDatasetId, sourceInfo.defaultConfig, sourceInfo.defaultSplit)
      : null,
  ]);
  return { sourceInfo, runs, recordCount, checkpoint };
}
