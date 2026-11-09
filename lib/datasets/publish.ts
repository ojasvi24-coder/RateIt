import "server-only";
import { createHash } from "crypto";
import { prisma } from "@/lib/db";

/**
 * The missing half of the dataset pipeline: everything in lib/datasets and
 * lib/datasets/kaggleAmazon.ts gets a source's rows as far as DatasetImportRecord
 * (research-staging) and stops there, by design, pending rights clearance. This module is
 * the one place that promotes a staged row into a live Review a shopper can actually see on
 * a product page or in search. It is intentionally separate from staging: a row can be
 * re-matched, re-reviewed, and re-run through this step any number of times without
 * re-downloading or re-parsing anything upstream.
 *
 * Gate, not bypass: this reads SourceRule the same way the staging step already does. It
 * never sets storageAllowed or displayAllowed itself. If a source is not both
 * storage-and-display-allowed, nothing here publishes anything for it, full stop.
 */

/** Below this match confidence, a row is left staged for a human to resolve rather than
 * auto-published: an uncertain product association must be flagged, never silently shown
 * attached to the wrong product. Stricter than kaggleAmazon.ts's 0.5 "worth reporting at
 * all" bar, since this threshold gates actually publishing content to shoppers. */
export const PUBLISH_MATCH_THRESHOLD = 0.65;

/** Safety ceiling matching the rest of this project's dataset tooling (see DECISIONS.md):
 * a single publish run above this many newly-created reviews needs an explicit override. */
export const PUBLISH_SAFETY_CEILING = 5000;

function normalizeText(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, " ");
}

function contentHashFor(productId: string, sourceProvider: string, text: string): string {
  return createHash("sha256").update(`${productId}|${sourceProvider}|${normalizeText(text)}`).digest("hex");
}

/** Mirrors prisma/seed.ts's "N months/days ago" parser so dates staged from a dataset row
 * (same shape) resolve the same way a seeded review's date would. Dataset rows may instead
 * carry an ISO-ish date string; that is tried first. */
function parsePayloadDate(value: unknown): Date | undefined {
  if (typeof value !== "string" || !value.trim()) return undefined;
  const relative = /^(\d+)\s+(day|month)s?\s+ago$/.exec(value.trim());
  if (relative) {
    const amount = Number(relative[1]);
    const unit = relative[2];
    const date = new Date();
    if (unit === "day") date.setDate(date.getDate() - amount);
    else date.setMonth(date.getMonth() - amount);
    return date;
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

interface DatasetRowPayload {
  text: string;
  rating?: number;
  ratingScale?: number;
  date?: string;
  asin?: string;
  externalReviewId?: string;
  helpfulVotes?: number;
}

export interface PublishOptions {
  /** Max staged rows to consider in this run. Defaults to a bounded batch, not "everything". */
  limit?: number;
  confirmLargeImport?: boolean;
}

export interface PublishSummary {
  source: string;
  blocked: boolean;
  blockedReason?: string;
  /** Staged rows examined this run. */
  considered: number;
  /** New Review rows created. */
  published: number;
  /** Row already had a matching Review (by sourceProvider+externalReviewId, or by
   * content hash as a second safety net): row marked published, nothing duplicated. */
  alreadyPublished: number;
  /** Staged but left unpublished: no product match, or below PUBLISH_MATCH_THRESHOLD.
   * Surfaced in /admin for a human to resolve, same as other uncertain-match flows. */
  needsReview: number;
  /** Paths the caller should revalidate (e.g. via next/cache's revalidatePath) now that
   * publication changed what they'd render. Reported, not acted on, here: revalidatePath
   * requires an active Next.js request-scoped store, which a plain script, a cron job, or
   * this module's own tests do not have. The one real caller with that context is
   * app/api/admin/import/publish/route.ts, which calls revalidatePath itself for each path
   * in this list. */
  pathsToRevalidate: string[];
}

/**
 * Idempotent: safe to call repeatedly for the same source. Already-published rows
 * (publishedReviewId set) are never reconsidered; a row that matches an existing Review by
 * (sourceProvider, externalReviewId) or by content hash is linked to it rather than
 * duplicated, which also makes this safe to run after a partial failure or an upstream
 * re-stage of the same rows.
 */
export async function publishEligibleRecords(
  source: string,
  options: PublishOptions = {},
): Promise<PublishSummary> {
  const rule = await prisma.sourceRule.findUnique({ where: { provider: source } });
  if (!rule) {
    return {
      source,
      blocked: true,
      blockedReason: `No SourceRule row for "${source}". Nothing is published without an explicit rule.`,
      considered: 0,
      published: 0,
      alreadyPublished: 0,
      needsReview: 0,
      pathsToRevalidate: [],
    };
  }
  if (!rule.storageAllowed || !rule.displayAllowed) {
    return {
      source,
      blocked: true,
      blockedReason:
        !rule.storageAllowed
          ? `SourceRule.storageAllowed is false for "${source}". See DECISIONS.md for why.`
          : `SourceRule.displayAllowed is false for "${source}". Staged rows exist but may not be shown. See DECISIONS.md for why.`,
      considered: 0,
      published: 0,
      alreadyPublished: 0,
      needsReview: 0,
      pathsToRevalidate: [],
    };
  }

  const limit = options.limit ?? 500;
  if (limit > PUBLISH_SAFETY_CEILING && !options.confirmLargeImport) {
    throw new Error(
      `Requested limit ${limit} exceeds the safety ceiling of ${PUBLISH_SAFETY_CEILING}. Pass confirmLargeImport to proceed anyway.`,
    );
  }

  const records = await prisma.datasetImportRecord.findMany({
    where: { source, publishedReviewId: null },
    orderBy: { rowIndex: "asc" },
    take: limit,
  });

  let published = 0;
  let alreadyPublished = 0;
  let needsReview = 0;
  const touchedSlugs = new Set<string>();

  for (const record of records) {
    if (!record.productSlug || (record.matchConfidence ?? 0) < PUBLISH_MATCH_THRESHOLD) {
      needsReview++;
      continue;
    }

    const product = await prisma.product.findUnique({ where: { slug: record.productSlug } });
    if (!product) {
      needsReview++;
      continue;
    }

    const existingByExternalId = await prisma.review.findUnique({
      where: { sourceProvider_externalReviewId: { sourceProvider: source, externalReviewId: record.externalId } },
    });
    if (existingByExternalId) {
      await prisma.datasetImportRecord.update({
        where: { id: record.id },
        data: { publishedReviewId: existingByExternalId.id, publishedAt: new Date() },
      });
      alreadyPublished++;
      continue;
    }

    let payload: DatasetRowPayload;
    try {
      payload = JSON.parse(record.payloadJson) as DatasetRowPayload;
    } catch {
      needsReview++;
      continue;
    }
    if (!payload.text || !payload.text.trim()) {
      needsReview++;
      continue;
    }

    const contentHash = contentHashFor(product.id, source, payload.text);
    const existingByContent = await prisma.review.findUnique({ where: { contentHash } });
    if (existingByContent) {
      await prisma.datasetImportRecord.update({
        where: { id: record.id },
        data: { publishedReviewId: existingByContent.id, publishedAt: new Date() },
      });
      alreadyPublished++;
      continue;
    }

    const review = await prisma.review.create({
      data: {
        productId: product.id,
        sourceProvider: source,
        sourceType: "marketplace",
        sourceName: source,
        sourceUrl: null,
        externalReviewId: record.externalId,
        externalProductId: payload.asin,
        rating: payload.rating,
        ratingScale: payload.ratingScale,
        text: payload.text,
        disclosure: "none_stated",
        reviewerContextTagsJson: "[]",
        publishedAt: parsePayloadDate(payload.date) ?? null,
        contentHash,
      },
    });

    await prisma.datasetImportRecord.update({
      where: { id: record.id },
      data: { publishedReviewId: review.id, publishedAt: new Date() },
    });
    published++;
    touchedSlugs.add(product.slug);
  }

  const pathsToRevalidate: string[] = [];
  if (published > 0) {
    for (const slug of touchedSlugs) {
      pathsToRevalidate.push(`/products/${slug}`);
    }
    pathsToRevalidate.push("/find", "/compare");
  }

  return {
    source,
    blocked: false,
    considered: records.length,
    published,
    alreadyPublished,
    needsReview,
    pathsToRevalidate,
  };
}

export interface SourceCoverage {
  source: string;
  storageAllowed: boolean;
  displayAllowed: boolean;
  staged: number;
  published: number;
  needsReview: number;
}

/** Accurate, queried-not-guessed totals per dataset source: how many rows are staged, how
 * many actually made it into a live Review, and how many are stuck needing a human to
 * resolve an uncertain or missing product match. Used by /admin so "coverage" is never a
 * claim this project cannot back with a count. */
export async function getSourceCoverage(source: string): Promise<SourceCoverage> {
  const [rule, staged, published] = await Promise.all([
    prisma.sourceRule.findUnique({ where: { provider: source } }),
    prisma.datasetImportRecord.count({ where: { source } }),
    prisma.datasetImportRecord.count({ where: { source, publishedReviewId: { not: null } } }),
  ]);
  return {
    source,
    storageAllowed: rule?.storageAllowed ?? false,
    displayAllowed: rule?.displayAllowed ?? false,
    staged,
    published,
    needsReview: staged - published,
  };
}
