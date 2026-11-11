import { createHash } from "crypto";
import { prisma } from "@/lib/db";
import { slugify } from "@/lib/ingestion/slug";
import type { IngestionSummary, RawImportReview, ReviewProviderId } from "@/lib/ingestion/types";

function normalizeText(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, " ");
}

function contentHashFor(productKey: string, provider: ReviewProviderId, text: string): string {
  return createHash("sha256").update(`${productKey}|${provider}|${normalizeText(text)}`).digest("hex");
}

async function recordIssue(
  runId: string,
  type: "uncertain_match" | "duplicate" | "validation_error" | "new_product_created",
  message: string,
  rawPayload: unknown,
  productId?: string,
) {
  await prisma.ingestionIssue.create({
    data: {
      ingestionRunId: runId,
      type,
      message,
      rawPayload: JSON.stringify(rawPayload),
      productId,
    },
  });
}

/**
 * Finds an existing product for an import row, or creates one as a draft if the row
 * carries enough fields to do so safely. Never guesses: a row with no identifier, no
 * slug, and no create payload is reported as an uncertain match rather than attached to
 * the wrong product.
 */
async function matchOrCreateProduct(
  runId: string,
  row: RawImportReview,
): Promise<{ productId: string } | { unmatched: true }> {
  const { identifier, slug, create } = row.product;

  if (identifier) {
    const match = await prisma.productIdentifier.findUnique({
      where: { type_value: { type: identifier.type, value: identifier.value } },
    });
    if (match) return { productId: match.productId };
  }

  if (slug) {
    const match = await prisma.product.findUnique({ where: { slug } });
    if (match) return { productId: match.id };
  }

  if (create) {
    const candidateSlug = slugify(`${create.brand}-${create.name}`);
    const existing = await prisma.product.findUnique({ where: { slug: candidateSlug } });
    if (existing) return { productId: existing.id };

    const product = await prisma.product.create({
      data: {
        slug: candidateSlug,
        category: create.category,
        name: create.name,
        brand: create.brand,
        summary: create.summary,
        priceText: create.priceText,
        status: "draft",
        specsJson: create.specs ? JSON.stringify(create.specs) : undefined,
        identifiers: create.identifiers
          ? { create: create.identifiers.map((i) => ({ type: i.type, value: i.value })) }
          : undefined,
        images: create.images
          ? {
              create: create.images.map((img) => ({
                url: img.url,
                kind: img.kind ?? "customer",
                attribution: img.attribution,
                sourceUrl: img.sourceUrl,
              })),
            }
          : undefined,
      },
    });
    await recordIssue(
      runId,
      "new_product_created",
      `Created "${product.name}" as a draft from an imported review. Review before publishing.`,
      row,
      product.id,
    );
    return { productId: product.id };
  }

  await recordIssue(runId, "uncertain_match", "No product identifier, slug, or create payload provided.", row);
  return { unmatched: true };
}

export class ConcurrentImportError extends Error {
  constructor(provider: string, sourceRef: string) {
    super(`An import for ${provider} "${sourceRef}" is already running. Wait for it to finish.`);
    this.name = "ConcurrentImportError";
  }
}

export class SourceNotPermittedError extends Error {
  constructor(provider: string) {
    super(`Storing content from "${provider}" is not permitted by its source rule. See /admin.`);
    this.name = "SourceNotPermittedError";
  }
}

export async function runIngestion(
  provider: ReviewProviderId,
  rows: RawImportReview[],
  meta?: { sourceRef?: string },
): Promise<IngestionSummary> {
  // Storage gate: a source rule can forbid persisting content from a provider even if the
  // adapter itself can reach it. Checked once per run, not per row, since it is a
  // per-provider policy, not a per-review one.
  const rule = await prisma.sourceRule.findUnique({ where: { provider } });
  if (rule && !rule.storageAllowed) {
    throw new SourceNotPermittedError(provider);
  }

  // Concurrency guard: a source identifier (e.g. a specific Reddit post URL) can only have
  // one in-flight run at a time, so a double-click or a retried request cannot race two
  // imports against the same content.
  if (meta?.sourceRef) {
    const inFlight = await prisma.ingestionRun.findFirst({
      where: { adapter: provider, sourceRef: meta.sourceRef, status: "running" },
    });
    if (inFlight) throw new ConcurrentImportError(provider, meta.sourceRef);
  }

  const run = await prisma.ingestionRun.create({
    data: { adapter: provider, status: "running", itemsFound: rows.length, sourceRef: meta?.sourceRef },
  });

  let imported = 0;
  let duplicate = 0;
  let unmatched = 0;
  let validationErrors = 0;

  for (const row of rows) {
    if (!row.text || row.text.trim().length === 0) {
      await recordIssue(run.id, "validation_error", "Review text is empty.", row);
      validationErrors++;
      continue;
    }

    const matchResult = await matchOrCreateProduct(run.id, row);
    if ("unmatched" in matchResult) {
      unmatched++;
      continue;
    }
    const { productId } = matchResult;

    const contentHash = contentHashFor(productId, provider, row.text);

    if (row.externalReviewId) {
      const existingByExternalId = await prisma.review.findUnique({
        where: { sourceProvider_externalReviewId: { sourceProvider: provider, externalReviewId: row.externalReviewId } },
      });
      if (existingByExternalId) {
        duplicate++;
        continue;
      }
    }
    const existingByHash = await prisma.review.findUnique({ where: { contentHash } });
    if (existingByHash) {
      duplicate++;
      continue;
    }

    await prisma.review.create({
      data: {
        productId,
        sourceProvider: provider,
        sourceType: row.sourceType ?? "marketplace",
        sourceName: row.sourceName,
        sourceUrl: row.sourceUrl,
        externalReviewId: row.externalReviewId,
        rating: row.rating,
        ratingScale: row.ratingScale,
        text: row.text,
        disclosure: row.disclosure ?? "none_stated",
        reviewerContextTagsJson: JSON.stringify(row.reviewerContextTags ?? []),
        publishedAt: row.publishedAt ? new Date(row.publishedAt) : undefined,
        contentHash,
        attributeMentions: row.attributeMentions
          ? {
              create: row.attributeMentions.map((m) => ({
                attribute: m.attribute,
                polarity: m.polarity,
                note: m.note,
              })),
            }
          : undefined,
        media: row.media
          ? {
              create: row.media.map((m) => ({
                url: m.url,
                kind: m.kind === "official" ? "official_photo" : "customer_photo",
              })),
            }
          : undefined,
      },
    });
    imported++;
  }

  // A row that is skipped as a duplicate was processed correctly, not a failure: do not
  // let an all-duplicate re-import (expected, idempotent behavior) read as "failed".
  const problems = unmatched + validationErrors;
  const status: IngestionSummary["status"] =
    rows.length > 0 && problems === rows.length
      ? "failed"
      : problems > 0
        ? "partial"
        : "success";

  await prisma.ingestionRun.update({
    where: { id: run.id },
    data: {
      status,
      finishedAt: new Date(),
      itemsImported: imported,
      itemsDuplicate: duplicate,
      itemsUnmatched: unmatched + validationErrors,
    },
  });

  return {
    runId: run.id,
    status,
    itemsFound: rows.length,
    itemsImported: imported,
    itemsDuplicate: duplicate,
    itemsUnmatched: unmatched + validationErrors,
  };
}
