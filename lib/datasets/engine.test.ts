import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

// This suite never makes a real network call: streamRows is mocked per-test to drive the
// engine's dedup/checkpoint/interrupt logic deterministically, the same way
// lib/ingestion/adapters/reddit.test.ts mocks its network layer. The live, real-network
// end-to-end run (stanfordnlp/imdb via Hugging Face's datasets-server) was verified
// manually against the actual API during this change; see the final report for those
// real numbers, not reproduced here since a test suite must not depend on an external host.
vi.mock("@/lib/datasets/huggingface", () => ({
  streamRows: vi.fn(),
}));

import { prisma } from "@/lib/db";
import { streamRows } from "@/lib/datasets/huggingface";
import { runDatasetImport, getCheckpoint, DatasetSourceDisabledError } from "@/lib/datasets/engine";

const TEST_SOURCE = "imdb_dataset" as const;
const TEST_DATASET = "stanfordnlp/imdb";
const TEST_CONFIG = "plain_text";
const TEST_SPLIT = "test";

function rowsFixture(count: number, startIndex = 0) {
  return Array.from({ length: count }, (_, i) => ({
    rowIndex: startIndex + i,
    row: { text: `fixture review ${startIndex + i}`, label: (startIndex + i) % 2 },
  }));
}

async function* asyncFromArray<T>(items: T[]) {
  for (const item of items) yield item;
}

async function cleanup() {
  await prisma.datasetImportRecord.deleteMany({ where: { source: TEST_SOURCE, datasetId: TEST_DATASET } });
  await prisma.datasetImportCheckpoint.deleteMany({ where: { source: TEST_SOURCE, datasetId: TEST_DATASET } });
  await prisma.ingestionRun.deleteMany({ where: { adapter: `dataset:${TEST_SOURCE}`, sourceRef: { contains: TEST_DATASET } } });
}

beforeEach(async () => {
  vi.mocked(streamRows).mockReset();
  await cleanup();
});

afterAll(cleanup);

describe("runDatasetImport", () => {
  it("imports rows and is a safe no-op on a duplicate re-import", async () => {
    const fixture = rowsFixture(5);
    vi.mocked(streamRows).mockImplementation(() => asyncFromArray(fixture));

    const first = await runDatasetImport({ source: TEST_SOURCE, limit: 5, batchSize: 5 });
    expect(first.status).toBe("success");
    expect(first.imported).toBe(5);
    expect(first.duplicate).toBe(0);

    vi.mocked(streamRows).mockImplementation(() => asyncFromArray(fixture));
    const second = await runDatasetImport({ source: TEST_SOURCE, limit: 5, batchSize: 5 });
    expect(second.imported).toBe(0);
    expect(second.duplicate).toBe(5);

    const stored = await prisma.datasetImportRecord.count({
      where: { source: TEST_SOURCE, datasetId: TEST_DATASET },
    });
    expect(stored).toBe(5); // not doubled
  });

  it("preserves sentiment labels as labels, never a numeric rating", async () => {
    vi.mocked(streamRows).mockImplementation(() => asyncFromArray(rowsFixture(2)));
    await runDatasetImport({ source: TEST_SOURCE, limit: 2, batchSize: 2 });

    const records = await prisma.datasetImportRecord.findMany({
      where: { source: TEST_SOURCE, datasetId: TEST_DATASET },
      orderBy: { rowIndex: "asc" },
    });
    expect(records.map((r) => r.sentimentLabel)).toEqual(["neg", "pos"]); // rowIndex 0,1 -> label 0,1
    for (const record of records) {
      expect(record).not.toHaveProperty("rating");
    }
  });

  it("handles an empty result set without error", async () => {
    vi.mocked(streamRows).mockImplementation(() => asyncFromArray([]));
    const summary = await runDatasetImport({ source: TEST_SOURCE, limit: 10 });
    expect(summary.status).toBe("success");
    expect(summary.processed).toBe(0);
    expect(summary.imported).toBe(0);
  });

  it("reports a failed request honestly instead of substituting fake data", async () => {
    vi.mocked(streamRows).mockImplementation(async function* () {
      throw new Error("simulated network failure");
    });
    const summary = await runDatasetImport({ source: TEST_SOURCE, limit: 10 });
    expect(summary.status).toBe("failed");
    expect(summary.imported).toBe(0);

    const stored = await prisma.datasetImportRecord.count({
      where: { source: TEST_SOURCE, datasetId: TEST_DATASET },
    });
    expect(stored).toBe(0); // nothing fabricated in place of the failed fetch
  });

  it("stops after the current batch on an interrupt request and saves a resumable checkpoint", async () => {
    vi.mocked(streamRows).mockImplementation(() => asyncFromArray(rowsFixture(20)));
    let stop = false;
    const summary = await runDatasetImport({
      source: TEST_SOURCE,
      limit: 20,
      batchSize: 5,
      shouldStop: () => {
        const result = stop;
        stop = true; // stop after the first batch is flushed
        return result === false ? false : true;
      },
    });
    // First call to shouldStop happens after batch 1 (5 rows) and returns false but flips
    // the flag, so batch 2 flushes and the second check returns true, stopping before batch 3.
    expect(summary.status).toBe("interrupted");
    expect(summary.processed).toBeLessThan(20);
    expect(summary.processed % 5).toBe(0); // stopped on a clean batch boundary

    const checkpoint = await getCheckpoint(TEST_SOURCE, TEST_DATASET, TEST_CONFIG, TEST_SPLIT);
    expect(checkpoint?.lastOffset).toBe(summary.processed);

    // Resuming must continue from the checkpoint, not re-fetch rows already processed.
    vi.mocked(streamRows).mockImplementation((_, __, ___, startOffset) =>
      asyncFromArray(rowsFixture(20 - startOffset, startOffset)),
    );
    const resumed = await runDatasetImport({ source: TEST_SOURCE, limit: 20 - summary.processed, resume: true });
    expect(resumed.startOffset).toBe(summary.processed);
    expect(resumed.duplicate).toBe(0); // every row in the resumed run is genuinely new

    const total = await prisma.datasetImportRecord.count({
      where: { source: TEST_SOURCE, datasetId: TEST_DATASET },
    });
    expect(total).toBe(20);
  });

  it("refuses a disabled source instead of silently substituting data", async () => {
    await expect(runDatasetImport({ source: "amazon_dataset", limit: 10 })).rejects.toThrow(
      DatasetSourceDisabledError,
    );
    await expect(runDatasetImport({ source: "yelp", limit: 10 })).rejects.toThrow(DatasetSourceDisabledError);
    await expect(runDatasetImport({ source: "google_local", limit: 10 })).rejects.toThrow(
      DatasetSourceDisabledError,
    );
  });

  it("refuses an over-ceiling limit without --confirm-large-import", async () => {
    await expect(runDatasetImport({ source: TEST_SOURCE, limit: 999_999 })).rejects.toThrow(/safety ceiling/);
  });
});
