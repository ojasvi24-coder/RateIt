import "dotenv/config";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { prisma } from "../lib/db";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * One-time data transfer: copies this project's real imported catalog from the local
 * dev.db SQLite file (never deployed, gitignored) into the real Postgres database the app
 * now runs against (see DECISIONS.md's "Production database" section for why the schema
 * moved to Postgres). Reads SQLite directly via node:sqlite, since the app's own Prisma
 * client is now Postgres-only and cannot open a sqlite file at all. Writes through the
 * app's real Prisma client (lib/db.ts), so every value passes through the same validation
 * Prisma would apply to any other write.
 *
 * Only the tables that affect what a shopper or the AI assistant actually sees are copied
 * (SourceRule, Product, ProductIdentifier, ProductImage, Review, ReviewAttributeMention,
 * ReviewMedia). Admin-only provenance tables (DatasetImportRecord, DatasetImportCheckpoint,
 * IngestionRun, IngestionIssue) are not copied: the real importers already ran successfully
 * once (this data is proof of that), and re-running them against this real database later,
 * if ever needed, would recreate that provenance trail honestly rather than copying a
 * record of imports that did not happen against this specific database.
 */

const SQLITE_PATH = path.join(__dirname, "..", "dev.db");

function toDate(value: unknown): Date | null {
  return typeof value === "string" ? new Date(value) : null;
}

function toBool(value: unknown): boolean {
  return Number(value) === 1;
}

async function main(): Promise<void> {
  const db = new DatabaseSync(SQLITE_PATH);

  const sourceRules = db.prepare(`SELECT * FROM SourceRule`).all() as Record<string, unknown>[];
  for (const r of sourceRules) {
    await prisma.sourceRule.upsert({
      where: { provider: r.provider as string },
      create: {
        id: r.id as string,
        provider: r.provider as string,
        storageAllowed: toBool(r.storageAllowed),
        displayAllowed: toBool(r.displayAllowed),
        aiProcessingAllowed: toBool(r.aiProcessingAllowed),
        retentionNote: r.retentionNote as string,
        refreshNote: r.refreshNote as string,
        deletionNote: r.deletionNote as string,
        updatedAt: toDate(r.updatedAt) ?? new Date(),
      },
      update: {},
    });
  }
  console.error(`SourceRule: ${sourceRules.length}`);

  const products = db.prepare(`SELECT * FROM Product`).all() as Record<string, unknown>[];
  const productData = products.map((p) => ({
    id: p.id as string,
    slug: p.slug as string,
    category: p.category as string,
    name: p.name as string,
    brand: p.brand as string,
    summary: p.summary as string,
    priceText: p.priceText as string | null,
    specsJson: p.specsJson as string | null,
    status: p.status as string,
    dataOrigin: p.dataOrigin as string,
    availabilityCountry: p.availabilityCountry as string | null,
    priceCurrency: p.priceCurrency as string | null,
    priceAmountCents: p.priceAmountCents as number | null,
    priceObservedAt: toDate(p.priceObservedAt),
    retailerRatingAverage: p.retailerRatingAverage as number | null,
    retailerRatingCount: p.retailerRatingCount as number | null,
    retailerRatingSource: p.retailerRatingSource as string | null,
    retailerRatingObservedAt: toDate(p.retailerRatingObservedAt),
    createdAt: toDate(p.createdAt) ?? new Date(),
    updatedAt: toDate(p.updatedAt) ?? new Date(),
  }));
  for (let i = 0; i < productData.length; i += 500) {
    await prisma.product.createMany({ data: productData.slice(i, i + 500), skipDuplicates: true });
  }
  console.error(`Product: ${productData.length}`);

  const identifiers = db.prepare(`SELECT * FROM ProductIdentifier`).all() as Record<string, unknown>[];
  const identifierData = identifiers.map((x) => ({
    id: x.id as string,
    productId: x.productId as string,
    type: x.type as string,
    value: x.value as string,
  }));
  for (let i = 0; i < identifierData.length; i += 500) {
    await prisma.productIdentifier.createMany({ data: identifierData.slice(i, i + 500), skipDuplicates: true });
  }
  console.error(`ProductIdentifier: ${identifierData.length}`);

  const images = db.prepare(`SELECT * FROM ProductImage`).all() as Record<string, unknown>[];
  const imageData = images.map((x) => ({
    id: x.id as string,
    productId: x.productId as string,
    url: x.url as string,
    kind: x.kind as string,
    attribution: x.attribution as string | null,
    sourceUrl: x.sourceUrl as string | null,
    verified: toBool(x.verified),
    createdAt: toDate(x.createdAt) ?? new Date(),
  }));
  for (let i = 0; i < imageData.length; i += 500) {
    await prisma.productImage.createMany({ data: imageData.slice(i, i + 500), skipDuplicates: true });
  }
  console.error(`ProductImage: ${imageData.length}`);

  const reviews = db.prepare(`SELECT * FROM Review`).all() as Record<string, unknown>[];
  const reviewData = reviews.map((x) => ({
    id: x.id as string,
    productId: x.productId as string,
    sourceProvider: x.sourceProvider as string,
    sourceType: x.sourceType as string,
    sourceName: x.sourceName as string,
    sourceUrl: x.sourceUrl as string | null,
    externalReviewId: x.externalReviewId as string | null,
    externalProductId: x.externalProductId as string | null,
    rating: x.rating as number | null,
    ratingScale: x.ratingScale as number | null,
    text: x.text as string,
    disclosure: x.disclosure as string,
    reviewerContextTagsJson: x.reviewerContextTagsJson as string,
    publishedAt: toDate(x.publishedAt),
    ingestedAt: toDate(x.ingestedAt) ?? new Date(),
    contentHash: x.contentHash as string,
  }));
  for (let i = 0; i < reviewData.length; i += 500) {
    await prisma.review.createMany({ data: reviewData.slice(i, i + 500), skipDuplicates: true });
  }
  console.error(`Review: ${reviewData.length}`);

  const mentions = db.prepare(`SELECT * FROM ReviewAttributeMention`).all() as Record<string, unknown>[];
  const mentionData = mentions.map((x) => ({
    id: x.id as string,
    reviewId: x.reviewId as string,
    attribute: x.attribute as string,
    polarity: x.polarity as string,
    note: x.note as string,
  }));
  for (let i = 0; i < mentionData.length; i += 500) {
    await prisma.reviewAttributeMention.createMany({ data: mentionData.slice(i, i + 500), skipDuplicates: true });
  }
  console.error(`ReviewAttributeMention: ${mentionData.length}`);

  const media = db.prepare(`SELECT * FROM ReviewMedia`).all() as Record<string, unknown>[];
  const mediaData = media.map((x) => ({
    id: x.id as string,
    reviewId: x.reviewId as string,
    url: x.url as string,
    kind: x.kind as string,
    attribution: x.attribution as string | null,
    sourceUrl: x.sourceUrl as string | null,
    verified: toBool(x.verified),
  }));
  for (let i = 0; i < mediaData.length; i += 500) {
    await prisma.reviewMedia.createMany({ data: mediaData.slice(i, i + 500), skipDuplicates: true });
  }
  console.error(`ReviewMedia: ${mediaData.length}`);

  db.close();
  console.log("Done.");
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? (error.stack ?? error.message) : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
