import { createHash } from "crypto";
import { prisma } from "@/lib/db";
import { slugify } from "@/lib/ingestion/slug";
import { getCategoryConfig, isKnownCategory } from "@/lib/matching/categories";
import { extractAttributeMentions } from "@/lib/matching/attributeExtraction";
import { computeReviewQualityScore } from "@/lib/matching/reviewQuality";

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

/**
 * Once a staged row is live as a Review, its payload is a second copy of the review text
 * (the staging table was as big as the reviews table). The payload is replaced with this
 * placeholder; the row itself stays, because its externalId is what stops a re-run from
 * staging the same review again. Nothing reads a published row's payload.
 */
export const PUBLISHED_PAYLOAD_PLACEHOLDER = "{}";

/** How many products are published at once. Keep at or below the database pool size
 * (DATABASE_POOL_MAX, default 5; set it to 10 or more for a large import). */
const PUBLISH_CONCURRENCY = Math.max(1, Math.min(8, Number(process.env.DATABASE_POOL_MAX ?? 5) - 1));

/** Only these sources carry the real verifiedPurchase/helpfulVotes signals
 * lib/matching/reviewQuality.ts's heuristic is built around. Every other source's reviews
 * keep qualityScore/verifiedPurchase/helpfulVotes null forever, which lib/matching/
 * index.ts's reviewWeight() treats as neutral, identical to today's behavior. */
const QUALITY_SCORED_SOURCES = new Set(["amazon_reviews_2023", "amazon_reviews_2018", "sephora_skincare"]);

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
  /** Real verified-purchase flag from the source. Absent (not false) means the source
   * doesn't carry this signal at all. */
  verifiedPurchase?: boolean;
  /** Real attribution, when the source carries it: a reviewer name or "source" fallback,
   * and a link to the original listing (never a guess, never fabricated). */
  sourceName?: string;
  sourceUrl?: string;
  /** Present on every row of a strong-identifier source (even rows 2..N for the same
   * listing, which carry no `create`): lets every row find the product an earlier row in
   * the same run may have already created, without needing a fuzzy title re-match. */
  identifierType?: string;
  identifierValue?: string;
  /**
   * Present only on the first row for a given listing: creates a brand-new product when
   * the identifier lookup above finds nothing. A strong external identifier (e.g.
   * ASIN/UPC/EAN) is required, never a fuzzy title match, since this creates a live,
   * customer-facing product.
   */
  create?: {
    identifierType: string;
    identifierValue: string;
    name: string;
    brand: string;
    category: string;
    subcategory?: string;
    summary: string;
    priceAmountCents?: number;
    priceCurrency?: string;
    priceText?: string;
    priceObservedAt?: string;
    availabilityCountry?: string;
    retailerRatingAverage?: number;
    retailerRatingCount?: number;
    retailerRatingSource?: string;
    images?: { url: string; kind?: string }[];
    specs?: Record<string, string>;
  };
}

export interface PublishOptions {
  /** Max staged rows to consider in this run. Defaults to a bounded batch, not "everything". */
  limit?: number;
  confirmLargeImport?: boolean;
  /** Only consider rows staged under this DatasetImportRecord.config. Lets a caller publish
   * disjoint slices of one source in parallel without two runs racing on the same rows. */
  config?: string;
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
    where: { source, publishedReviewId: null, ...(options.config ? { config: options.config } : {}) },
    orderBy: { rowIndex: "asc" },
    take: limit,
  });

  let published = 0;
  let alreadyPublished = 0;
  let needsReview = 0;
  const touchedSlugs = new Set<string>();
  // Same-run near-duplicate tracking for lib/matching/reviewQuality.ts, keyed by product id.
  // Only populated for QUALITY_SCORED_SOURCES; an honest, run-scoped limit, not a claim of
  // full historical duplicate coverage.
  const seenTextsByProduct = new Map<string, Set<string>>();

  // Records for the same product are processed one after another; different products run
  // in parallel. Each record costs several database round trips, and against a hosted
  // database that latency (not CPU) is what makes a large publish take hours when it runs
  // one record at a time. Grouping by the product the record belongs to keeps the
  // find-or-create-by-identifier logic below free of races within a product.
  const processRecord = async (record: (typeof records)[number]): Promise<void> => {
    const existingByExternalId = await prisma.review.findUnique({
      where: { sourceProvider_externalReviewId: { sourceProvider: source, externalReviewId: record.externalId } },
    });
    if (existingByExternalId) {
      await prisma.datasetImportRecord.update({
        where: { id: record.id },
        data: { publishedReviewId: existingByExternalId.id, publishedAt: new Date(), payloadJson: PUBLISHED_PAYLOAD_PLACEHOLDER },
      });
      alreadyPublished++;
      return;
    }

    let payload: DatasetRowPayload;
    try {
      payload = JSON.parse(record.payloadJson) as DatasetRowPayload;
    } catch {
      needsReview++;
      return;
    }
    if (!payload.text || !payload.text.trim()) {
      needsReview++;
      return;
    }

    // Fuzzy title-match path (e.g. amazon_kaggle): trust only at or above the threshold.
    let product =
      record.productSlug && (record.matchConfidence ?? 0) >= PUBLISH_MATCH_THRESHOLD
        ? await prisma.product.findUnique({ where: { slug: record.productSlug } })
        : null;

    // Strong-identifier find-or-create path: used by sources with no pre-existing catalog
    // to match onto (a real external id like ASIN/UPC/EAN is definitionally higher
    // confidence than jaccard title matching, so it bypasses PUBLISH_MATCH_THRESHOLD).
    // identifierType/identifierValue are present on EVERY row of such a source (not just
    // the first), so row 2..N for the same listing finds the product an earlier row in
    // this same run already created, instead of each falling through to needsReview.
    const identifierType = payload.identifierType ?? payload.create?.identifierType;
    const identifierValue = payload.identifierValue ?? payload.create?.identifierValue;
    if (!product && identifierType && identifierValue) {
      const existingIdentifier = await prisma.productIdentifier.findUnique({
        where: { type_value: { type: identifierType, value: identifierValue } },
      });
      if (existingIdentifier) {
        product = await prisma.product.findUnique({ where: { id: existingIdentifier.productId } });
      } else if (payload.create) {
        const c = payload.create;
        // Names/brands are not guaranteed unique (e.g. a source with no real product
        // title field at all may fall back to a reviewer-written headline, which
        // genuinely repeats across unrelated products). The identifier always is, so
        // disambiguate with it rather than risk a slug collision between two different
        // real products.
        const baseSlug = slugify(`${c.brand}-${c.name}`);
        const collision = await prisma.product.findUnique({ where: { slug: baseSlug } });
        const slug = collision ? `${baseSlug}-${slugify(identifierValue)}` : baseSlug;
        const createProduct = (slugValue: string) =>
          prisma.product.create({
          data: {
            slug: slugValue,
            category: c.category,
            subcategory: c.subcategory ?? null,
            name: c.name,
            brand: c.brand,
            summary: c.summary,
            status: "published",
            specsJson: c.specs && Object.keys(c.specs).length > 0 ? JSON.stringify(c.specs) : null,
            availabilityCountry: c.availabilityCountry ?? null,
            priceCurrency: c.priceCurrency ?? null,
            priceAmountCents: c.priceAmountCents ?? null,
            priceText: c.priceText ?? null,
            priceObservedAt: c.priceObservedAt
              ? new Date(c.priceObservedAt)
              : c.priceAmountCents != null
                ? new Date()
                : null,
            retailerRatingAverage: c.retailerRatingAverage ?? null,
            retailerRatingCount: c.retailerRatingCount ?? null,
            retailerRatingSource: c.retailerRatingSource ?? null,
            retailerRatingObservedAt: c.retailerRatingAverage != null ? new Date() : null,
            identifiers: { create: [{ type: identifierType, value: identifierValue }] },
            images: c.images
              ? { create: c.images.map((img) => ({ url: img.url, kind: img.kind ?? "official" })) }
              : undefined,
          },
        });
        try {
          product = await createProduct(slug);
        } catch (error) {
          // Two products published at the same moment can pick the same slug (the check above
          // is not atomic). The identifier is unique per product, so retry once with it.
          const code = (error as { code?: string }).code;
          if (code !== "P2002") throw error;
          const existingNow = await prisma.productIdentifier.findUnique({
            where: { type_value: { type: identifierType, value: identifierValue } },
          });
          product = existingNow
            ? await prisma.product.findUnique({ where: { id: existingNow.productId } })
            : await createProduct(`${baseSlug}-${slugify(identifierValue)}`);
        }
      }
    }

    if (!product) {
      needsReview++;
      return;
    }

    const contentHash = contentHashFor(product.id, source, payload.text);
    const existingByContent = await prisma.review.findUnique({ where: { contentHash } });
    if (existingByContent) {
      await prisma.datasetImportRecord.update({
        where: { id: record.id },
        data: { publishedReviewId: existingByContent.id, publishedAt: new Date(), payloadJson: PUBLISHED_PAYLOAD_PLACEHOLDER },
      });
      alreadyPublished++;
      return;
    }

    // Keyword-match the review text against the product's own category vocabulary so the
    // rule-based matching engine behind /find has real evidence to rank on. See
    // lib/matching/attributeExtraction.ts for exactly what this does and does not claim.
    // Computed before the review row exists (attribute mentions need no review id) so its
    // count can feed lib/matching/reviewQuality.ts's relevance factor below.
    const mentions = isKnownCategory(product.category)
      ? extractAttributeMentions(payload.text, payload.rating, payload.ratingScale, getCategoryConfig(product.category))
      : [];

    let qualityScore: number | null = null;
    if (QUALITY_SCORED_SOURCES.has(source)) {
      const normalized = payload.text.trim().toLowerCase().replace(/\s+/g, " ");
      const siblingTexts = seenTextsByProduct.get(product.id) ?? new Set<string>();
      qualityScore = computeReviewQualityScore({
        text: payload.text,
        attributeMentionCount: mentions.length,
        verifiedPurchase: payload.verifiedPurchase ?? null,
        helpfulVotes: payload.helpfulVotes ?? null,
        siblingNormalizedTexts: [...siblingTexts],
      });
      siblingTexts.add(normalized);
      seenTextsByProduct.set(product.id, siblingTexts);
    }

    const review = await prisma.review.create({
      data: {
        productId: product.id,
        sourceProvider: source,
        sourceType: "marketplace",
        sourceName: payload.sourceName ?? source,
        sourceUrl: payload.sourceUrl ?? null,
        externalReviewId: record.externalId,
        externalProductId: payload.asin,
        rating: payload.rating,
        ratingScale: payload.ratingScale,
        text: payload.text,
        disclosure: "none_stated",
        reviewerContextTagsJson: "[]",
        verifiedPurchase: QUALITY_SCORED_SOURCES.has(source) ? payload.verifiedPurchase ?? null : null,
        helpfulVotes: QUALITY_SCORED_SOURCES.has(source) ? payload.helpfulVotes ?? null : null,
        qualityScore,
        publishedAt: parsePayloadDate(payload.date) ?? null,
        contentHash,
      },
    });

    if (mentions.length > 0) {
      await prisma.reviewAttributeMention.createMany({
        data: mentions.map((m) => ({ reviewId: review.id, attribute: m.attribute, polarity: m.polarity, note: m.note })),
      });
    }

    await prisma.datasetImportRecord.update({
      where: { id: record.id },
      data: { publishedReviewId: review.id, publishedAt: new Date(), payloadJson: PUBLISHED_PAYLOAD_PLACEHOLDER },
    });
    published++;
    touchedSlugs.add(product.slug);
  };

  const groups = new Map<string, typeof records>();
  for (const record of records) {
    let key = `record:${record.id}`;
    try {
      const payload = JSON.parse(record.payloadJson) as { identifierType?: string; identifierValue?: string; create?: { identifierType?: string; identifierValue?: string } };
      const type = payload.identifierType ?? payload.create?.identifierType;
      const value = payload.identifierValue ?? payload.create?.identifierValue;
      if (type && value) key = `${type}:${value}`;
      else if (record.productSlug) key = `slug:${record.productSlug}`;
    } catch {
      // An unparseable payload is handled (counted as needing review) inside processRecord.
    }
    const group = groups.get(key);
    if (group) group.push(record);
    else groups.set(key, [record]);
  }
  const queue = [...groups.values()];
  const workers = Array.from({ length: Math.min(PUBLISH_CONCURRENCY, queue.length) }, async () => {
    for (let group = queue.shift(); group; group = queue.shift()) {
      for (const record of group) await processRecord(record);
    }
  });
  await Promise.all(workers);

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
