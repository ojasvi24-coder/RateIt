import { afterAll, describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { manualImportAdapter } from "./manual-import";
import { runIngestion } from "@/lib/ingestion/engine";

// Integration tests against the real seeded database (same convention as
// lib/ingestion/adapters/reddit.test.ts). Everything created here is cleaned up in
// afterAll so it never shows up in the running app's product counts or search results.

const TEST_SLUG_PREFIX = `test-manual-import-${Date.now()}`;

afterAll(async () => {
  await prisma.review.deleteMany({ where: { product: { slug: { startsWith: TEST_SLUG_PREFIX } } } });
  await prisma.productImage.deleteMany({ where: { product: { slug: { startsWith: TEST_SLUG_PREFIX } } } });
  await prisma.productIdentifier.deleteMany({ where: { product: { slug: { startsWith: TEST_SLUG_PREFIX } } } });
  await prisma.product.deleteMany({ where: { slug: { startsWith: TEST_SLUG_PREFIX } } });
  await prisma.ingestionRun.deleteMany({ where: { sourceRef: { startsWith: TEST_SLUG_PREFIX } } });
});

describe("manualImportAdapter.fetchRaw", () => {
  it("rejects a create payload with an unknown category before it reaches the database", async () => {
    await expect(
      manualImportAdapter.fetchRaw([
        {
          product: {
            create: {
              name: "Test Product",
              brand: "Test",
              category: "not_a_real_category",
              summary: "Should never be created.",
            },
          },
          text: "A review.",
          sourceName: "Test",
        },
      ]),
    ).rejects.toThrow();

    const count = await prisma.product.count({ where: { name: "Test Product" } });
    expect(count).toBe(0);
  });

  it("accepts a create payload with a real category id", async () => {
    const rows = await manualImportAdapter.fetchRaw([
      {
        product: {
          create: {
            name: `${TEST_SLUG_PREFIX}-electronics-product`,
            brand: "Test",
            category: "electronics",
            summary: "A throwaway product for this test.",
          },
        },
        text: "A review.",
        sourceName: "Test",
      },
    ]);
    expect(rows).toHaveLength(1);
  });
});

describe("runIngestion with specs and images on a create payload", () => {
  it("round-trips specs into Product.specsJson and images into ProductImage", async () => {
    const slug = `${TEST_SLUG_PREFIX}-specs-images`;
    const rows = await manualImportAdapter.fetchRaw([
      {
        product: {
          create: {
            name: slug,
            brand: "Not stated",
            category: "home_kitchen",
            summary: "A throwaway product for this test.",
            specs: { "Amazon-reported rating count (test)": "1,234" },
            images: [
              {
                url: "https://m.media-amazon.com/images/I/test.jpg",
                kind: "official",
                attribution: "test attribution",
                sourceUrl: "https://www.amazon.in/dp/TESTASIN",
              },
            ],
            identifiers: [{ type: "asin", value: `TESTASIN-${Date.now()}` }],
          },
        },
        text: "A review mentioning specs and images.",
        sourceName: "Test",
      },
    ]);

    const summary = await runIngestion("manual_import", rows, { sourceRef: `${TEST_SLUG_PREFIX}-specs-images-run` });
    expect(summary.itemsImported).toBe(1);

    const product = await prisma.product.findFirst({ where: { name: slug }, include: { images: true } });
    expect(product).not.toBeNull();
    expect(product?.specsJson).toBe(JSON.stringify({ "Amazon-reported rating count (test)": "1,234" }));
    expect(product?.images).toHaveLength(1);
    expect(product?.images[0]?.url).toBe("https://m.media-amazon.com/images/I/test.jpg");
    expect(product?.images[0]?.kind).toBe("official");
  });
});
