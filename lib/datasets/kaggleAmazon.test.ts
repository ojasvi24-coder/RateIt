import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import {
  KAGGLE_AMAZON_SOURCE_ID,
  KaggleAmazonConcurrentImportError,
  KaggleAmazonDisabledError,
  SAFETY_CEILING,
  getKaggleAmazonResumeOffset,
  getKaggleAmazonStatus,
  ingestKaggleAmazonBatch,
  matchProductByTitle,
} from "./kaggleAmazon";

// Integration tests against the real seeded database (same convention as
// lib/ingestion/adapters/reddit.test.ts). No network call of any kind happens here: this
// module never calls kagglehub or any Kaggle endpoint, it only receives already-parsed
// rows, so there is nothing to mock at the network layer. Everything created here is
// cleaned up in afterAll.

const TEST_SLUG = `test-kaggle-amazon-${Date.now()}`;
const TEST_FILE = `test-file-${Date.now()}.csv`;

function row(overrides: Partial<Parameters<typeof ingestKaggleAmazonBatch>[0]["rows"][number]> = {}) {
  return {
    rowIndex: 0,
    text: "Works great, very happy with it.",
    productTitle: "Something Unrelated",
    ...overrides,
  };
}

beforeAll(async () => {
  await prisma.product.create({
    data: {
      slug: TEST_SLUG,
      category: "headphones",
      name: "Aurora Comfort Pro",
      brand: "Aurora",
      summary: "Throwaway product for kaggle-amazon import tests, deleted in afterAll.",
      status: "draft",
    },
  });
});

afterAll(async () => {
  await prisma.product.delete({ where: { slug: TEST_SLUG } }).catch(() => {});
  await prisma.datasetImportRecord.deleteMany({ where: { config: { startsWith: "test-file-" } } });
  await prisma.ingestionRun.deleteMany({ where: { sourceRef: { contains: "test-file-" } } });
  await prisma.sourceRule.update({
    where: { provider: KAGGLE_AMAZON_SOURCE_ID },
    data: { storageAllowed: false },
  }).catch(() => {});
});

describe("matchProductByTitle", () => {
  it("returns null when there is no overlap with the catalog", async () => {
    const match = await matchProductByTitle("Totally Different Gadget XYZ");
    expect(match).toBeNull();
  });

  it("matches on brand + name word overlap above the threshold", async () => {
    const match = await matchProductByTitle("Aurora Comfort Pro Headphones");
    expect(match).not.toBeNull();
    expect(match?.slug).toBe(TEST_SLUG);
  });

  it("returns null for an undefined title", async () => {
    expect(await matchProductByTitle(undefined)).toBeNull();
  });
});

describe("ingestKaggleAmazonBatch: storage gate", () => {
  it("rejects a real (non-dry-run) import when storageAllowed is false", async () => {
    await prisma.sourceRule.update({
      where: { provider: KAGGLE_AMAZON_SOURCE_ID },
      data: { storageAllowed: false },
    });

    await expect(
      ingestKaggleAmazonBatch({ file: TEST_FILE, rows: [row()], dryRun: false }),
    ).rejects.toThrow(KaggleAmazonDisabledError);
  });

  it("still allows --dry-run to validate the pipeline when storageAllowed is false", async () => {
    const summary = await ingestKaggleAmazonBatch({ file: TEST_FILE, rows: [row()], dryRun: true });
    expect(summary.dryRun).toBe(true);
    expect(summary.imported).toBe(1);

    const stored = await prisma.datasetImportRecord.count({ where: { config: TEST_FILE } });
    expect(stored).toBe(0); // dry-run must never persist anything
  });

  it("imports for real once storageAllowed is explicitly turned on, and dedups a repeat", async () => {
    await prisma.sourceRule.update({
      where: { provider: KAGGLE_AMAZON_SOURCE_ID },
      data: { storageAllowed: true },
    });

    const first = await ingestKaggleAmazonBatch({
      file: TEST_FILE,
      rows: [row({ rowIndex: 1, externalReviewId: "r1" }), row({ rowIndex: 2, externalReviewId: "r2" })],
      dryRun: false,
    });
    expect(first.imported).toBe(2);
    expect(first.duplicate).toBe(0);

    const second = await ingestKaggleAmazonBatch({
      file: TEST_FILE,
      rows: [row({ rowIndex: 1, externalReviewId: "r1" }), row({ rowIndex: 2, externalReviewId: "r2" })],
      dryRun: false,
    });
    expect(second.imported).toBe(0);
    expect(second.duplicate).toBe(2);

    await prisma.sourceRule.update({
      where: { provider: KAGGLE_AMAZON_SOURCE_ID },
      data: { storageAllowed: false },
    });
  });

  it("skips a row with blank text instead of storing or crashing", async () => {
    await prisma.sourceRule.update({
      where: { provider: KAGGLE_AMAZON_SOURCE_ID },
      data: { storageAllowed: true },
    });

    const summary = await ingestKaggleAmazonBatch({
      file: `${TEST_FILE}-blank`,
      rows: [row({ rowIndex: 99, text: "   ", externalReviewId: "blank" })],
      dryRun: false,
    });
    expect(summary.skipped).toBe(1);
    expect(summary.imported).toBe(0);

    await prisma.sourceRule.update({
      where: { provider: KAGGLE_AMAZON_SOURCE_ID },
      data: { storageAllowed: false },
    });
    await prisma.datasetImportRecord.deleteMany({ where: { config: `${TEST_FILE}-blank` } });
  });
});

describe("ingestKaggleAmazonBatch: safety ceiling and concurrency", () => {
  it("refuses a batch over the safety ceiling without confirmLargeImport", async () => {
    const rows = Array.from({ length: SAFETY_CEILING + 1 }, (_, i) => row({ rowIndex: i }));
    await expect(ingestKaggleAmazonBatch({ file: `${TEST_FILE}-big`, rows, dryRun: true })).rejects.toThrow(
      /safety ceiling/,
    );
  });

  it("rejects a second concurrent (non-dry-run) import for the same file", async () => {
    await prisma.sourceRule.update({
      where: { provider: KAGGLE_AMAZON_SOURCE_ID },
      data: { storageAllowed: true },
    });

    const concurrentFile = `${TEST_FILE}-concurrent`;
    await prisma.ingestionRun.create({
      data: {
        adapter: `dataset:${KAGGLE_AMAZON_SOURCE_ID}`,
        status: "running",
        itemsFound: 1,
        sourceRef: `cynthiarempel/amazon-us-customer-reviews-dataset/${concurrentFile}`,
      },
    });

    await expect(
      ingestKaggleAmazonBatch({ file: concurrentFile, rows: [row()], dryRun: false }),
    ).rejects.toThrow(KaggleAmazonConcurrentImportError);

    await prisma.ingestionRun.deleteMany({
      where: { sourceRef: `cynthiarempel/amazon-us-customer-reviews-dataset/${concurrentFile}` },
    });
    await prisma.sourceRule.update({
      where: { provider: KAGGLE_AMAZON_SOURCE_ID },
      data: { storageAllowed: false },
    });
  });
});

describe("resume offset and status", () => {
  it("reports resume offset 0 for a file with no stored rows", async () => {
    expect(await getKaggleAmazonResumeOffset(`${TEST_FILE}-never-imported`)).toBe(0);
  });

  it("reports resume offset as one past the highest stored rowIndex", async () => {
    await prisma.sourceRule.update({
      where: { provider: KAGGLE_AMAZON_SOURCE_ID },
      data: { storageAllowed: true },
    });
    const resumeFile = `${TEST_FILE}-resume`;
    await ingestKaggleAmazonBatch({
      file: resumeFile,
      rows: [row({ rowIndex: 5, externalReviewId: "a" }), row({ rowIndex: 9, externalReviewId: "b" })],
      dryRun: false,
    });
    expect(await getKaggleAmazonResumeOffset(resumeFile)).toBe(10);

    await prisma.datasetImportRecord.deleteMany({ where: { config: resumeFile } });
    await prisma.sourceRule.update({
      where: { provider: KAGGLE_AMAZON_SOURCE_ID },
      data: { storageAllowed: false },
    });
  });

  it("getKaggleAmazonStatus returns the seeded SourceRule and honest zero counts for an untouched file", async () => {
    const status = await getKaggleAmazonStatus(`${TEST_FILE}-untouched`);
    expect(status.rule?.storageAllowed).toBe(false);
    expect(status.resumeOffset).toBe(0);
  });
});
