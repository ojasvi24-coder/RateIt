import { isUsableImage } from "@/lib/catalog/imageRules";
import { sortByEvidenceStrength } from "@/lib/catalog/evidence";
import "server-only";
import { prisma, inBatches } from "@/lib/db";
import { computeAggregateRating } from "@/lib/ratings";
import { getCategoryConfig } from "@/lib/matching/categories";
import { customerFacingWhere, isCustomerFacingEligible } from "@/lib/matching/eligibility";
import type {
  AggregateRating,
  AttributeFit,
  AttributeKey,
  CategoryConfig,
  CategoryId,
  Conflict,
  FitLabel,
  Insight,
  MatchReason,
  NotStatedItem,
  PriorityDefinition,
  PriorityKey,
  Product,
  Review,
  SourceType,
} from "@/lib/types";
import type { Prisma } from "@/lib/generated/prisma/client";

export { getCategoryConfig, getAllCategoryConfigs, isKnownCategory } from "@/lib/matching/categories";

const MIN_REVIEWS_FOR_CONFIDENCE = 3;
const CONTEXT_BOOST_WEIGHT = 1;
const BASE_WEIGHT = 1;

type DbProduct = Prisma.ProductGetPayload<{ include: { images: true } }>;
type DbReview = Prisma.ReviewGetPayload<{ include: { attributeMentions: true; media: true } }>;

export function mapProduct(row: DbProduct): Product {
  return {
    id: row.slug,
    name: row.name,
    brand: row.brand,
    priceText: row.priceText,
    summary: row.summary,
    category: row.category as CategoryId,
    subcategory: row.subcategory,
    status: row.status as "draft" | "published",
    specs: row.specsJson ? (JSON.parse(row.specsJson) as Record<string, string>) : null,
    reviewVersion: row.reviewVersion,
    // Only images that can actually be shown: not a placeholder, not flagged broken.
    images: row.images.filter(isUsableImage).map((img) => ({
      id: img.id,
      url: img.url,
      kind: img.kind as "official" | "customer" | "placeholder",
      attribution: img.attribution,
      sourceUrl: img.sourceUrl,
      verified: img.verified,
    })),
    dataOrigin: row.dataOrigin,
    availabilityCountry: row.availabilityCountry,
    priceCurrency: row.priceCurrency,
    priceAmountCents: row.priceAmountCents,
    priceObservedAt: row.priceObservedAt ? row.priceObservedAt.toISOString() : null,
    retailerRatingAverage: row.retailerRatingAverage,
    retailerRatingCount: row.retailerRatingCount,
    retailerRatingSource: row.retailerRatingSource,
    retailerRatingObservedAt: row.retailerRatingObservedAt ? row.retailerRatingObservedAt.toISOString() : null,
  };
}

export function mapReview(row: DbReview, productSlug: string): Review {
  return {
    id: row.id,
    productId: productSlug,
    text: row.text,
    rating: row.rating ?? undefined,
    ratingScale: row.ratingScale ?? undefined,
    sourceType: row.sourceType as SourceType,
    sourceName: row.sourceName,
    url: row.sourceUrl ?? undefined,
    disclosure: row.disclosure as Review["disclosure"],
    reviewerContextTags: JSON.parse(row.reviewerContextTagsJson) as string[],
    attributeMentions: row.attributeMentions.map((m) => ({
      attribute: m.attribute,
      polarity: m.polarity as Review["attributeMentions"][number]["polarity"],
      note: m.note,
    })),
    publishedAt: row.publishedAt ? row.publishedAt.toISOString() : null,
    media: row.media.map((m) => ({
      id: m.id,
      url: m.url,
      kind: m.kind,
      attribution: m.attribution,
      sourceUrl: m.sourceUrl,
      verified: m.verified,
    })),
    verifiedPurchase: row.verifiedPurchase,
    helpfulVotes: row.helpfulVotes,
    qualityScore: row.qualityScore,
  };
}

export async function getProduct(
  slug: string,
  options?: { requireEligible?: boolean },
): Promise<Product | null> {
  const requireEligible = options?.requireEligible ?? true;
  const row = await prisma.product.findUnique({ where: { slug }, include: { images: true } });
  if (!row) return null;
  if (requireEligible && !isCustomerFacingEligible(row)) return null;
  return mapProduct(row);
}

export async function productsForCategory(
  categoryId: CategoryId,
  options?: { includeDrafts?: boolean; includeFictionalSeed?: boolean; subcategoryKey?: string },
): Promise<Product[]> {
  // includeFictionalSeed is a test-only escape hatch (see lib/matching/index.test.ts): it
  // exercises the matching engine directly against the hand-authored fixture products,
  // scoped explicitly to dataOrigin: "fictional_seed" so it keeps meaning exactly that even
  // once real imported products land in the same category (as the real headphones import
  // now does), rather than reading as "every product in this category, eligible or not."
  // Never used by a customer-facing read path, which always goes through
  // customerFacingWhere() instead.
  const where: Prisma.ProductWhereInput = options?.includeFictionalSeed
    ? {
        category: categoryId,
        dataOrigin: "fictional_seed",
        status: options?.includeDrafts ? undefined : "published",
      }
    : { category: categoryId, ...customerFacingWhere() };

  // subcategoryKey is a key into the category's own config (data/categories/*.json), not
  // a raw taxonomy string: a config bucket can map several real source values onto one
  // shopper-facing filter (e.g. "controllers" covers both "Controllers" and "Gamepads &
  // Standard Controllers" from the same source). An unknown key matches nothing, rather
  // than silently falling back to the unfiltered list.
  if (options?.subcategoryKey) {
    const subcategoryDef = getCategoryConfig(categoryId).subcategories?.find(
      (s) => s.key === options.subcategoryKey,
    );
    where.subcategory = { in: subcategoryDef?.matchKeywords ?? [] };
  }

  const rows = await prisma.product.findMany({
    where,
    orderBy: { name: "asc" },
    include: { images: true },
  });
  return rows.map(mapProduct);
}

export async function reviewsForProduct(
  slug: string,
  options?: { requireEligible?: boolean },
): Promise<Review[]> {
  const requireEligible = options?.requireEligible ?? true;
  const product = await prisma.product.findUnique({ where: { slug }, include: { images: true } });
  if (!product) return [];
  if (requireEligible && !isCustomerFacingEligible(product)) return [];
  const rows = await prisma.review.findMany({
    where: { productId: product.id, status: "published" },
    include: { attributeMentions: true, media: true },
    orderBy: { publishedAt: "desc" },
  });
  // Strongest evidence first, so the first reviews a shopper sees (and the first ones any
  // summary draws on) are the most concrete. The newest-first order from the query is kept
  // among reviews of equal strength.
  return sortByEvidenceStrength(rows.map((r) => mapReview(r, slug)));
}

export async function getAggregateRating(slug: string): Promise<AggregateRating> {
  const reviews = await reviewsForProduct(slug);
  return computeAggregateRating(reviews);
}

function priorityDefinition(categoryConfig: CategoryConfig, key: PriorityKey): PriorityDefinition {
  const def = categoryConfig.priorities.find((p) => p.key === key);
  if (!def) {
    throw new Error(`Unknown priority key "${key}" for category ${categoryConfig.category}`);
  }
  return def;
}

/** Reviews from a source lib/matching/reviewQuality.ts doesn't score (every source except
 * amazon_reviews_2023/sephora_skincare, see lib/datasets/publish.ts) have qualityScore ===
 * null forever; this multiplier keeps their weight exactly what it was before quality
 * scoring existed, so no existing /find, /products/[id], or /compare result changes. */
const NEUTRAL_QUALITY_MULTIPLIER = 1;

function reviewWeight(review: Review, contextBoost: string[]): number {
  const boosted = review.reviewerContextTags.some((tag) => contextBoost.includes(tag));
  const base = boosted ? BASE_WEIGHT + CONTEXT_BOOST_WEIGHT : BASE_WEIGHT;
  return base * (review.qualityScore ?? NEUTRAL_QUALITY_MULTIPLIER);
}

interface AttributeAggregate {
  attribute: AttributeKey;
  positiveReviewIds: string[];
  negativeReviewIds: string[];
  mixedReviewIds: string[];
  positiveWeight: number;
  negativeWeight: number;
}

function aggregateAttribute(
  reviews: Review[],
  attribute: AttributeKey,
  contextBoost: string[],
): AttributeAggregate {
  const aggregate: AttributeAggregate = {
    attribute,
    positiveReviewIds: [],
    negativeReviewIds: [],
    mixedReviewIds: [],
    positiveWeight: 0,
    negativeWeight: 0,
  };

  for (const review of reviews) {
    for (const mention of review.attributeMentions) {
      if (mention.attribute !== attribute) continue;
      const weight = reviewWeight(review, contextBoost);
      if (mention.polarity === "positive") {
        aggregate.positiveReviewIds.push(review.id);
        aggregate.positiveWeight += weight;
      } else if (mention.polarity === "negative") {
        aggregate.negativeReviewIds.push(review.id);
        aggregate.negativeWeight += weight;
      } else {
        aggregate.mixedReviewIds.push(review.id);
      }
    }
  }

  return aggregate;
}

function totalEvidenceCount(aggregate: AttributeAggregate): number {
  return (
    aggregate.positiveReviewIds.length +
    aggregate.negativeReviewIds.length +
    aggregate.mixedReviewIds.length
  );
}

function labelForAggregate(aggregate: AttributeAggregate): FitLabel {
  if (totalEvidenceCount(aggregate) < MIN_REVIEWS_FOR_CONFIDENCE) {
    return "not_enough_reviews";
  }
  const hasPositive = aggregate.positiveReviewIds.length > 0;
  const hasNegative = aggregate.negativeReviewIds.length > 0;
  if (hasPositive && hasNegative) return "mixed";
  if (hasPositive) return "good_fit";
  if (hasNegative) return "trade_off";
  return "mixed";
}

function summaryForAggregate(label: FitLabel, priorityLabel: string): string {
  switch (label) {
    case "good_fit":
      return `Good fit: reviewers consistently report this works well for ${priorityLabel.toLowerCase()}.`;
    case "trade_off":
      return `Trade-off: reviewers consistently report issues with ${priorityLabel.toLowerCase()}.`;
    case "mixed":
      return `Mixed: reviewers disagree on ${priorityLabel.toLowerCase()}, depending on their use case.`;
    case "not_enough_reviews":
      return `Not enough reviews on ${priorityLabel.toLowerCase()} yet.`;
  }
}

function buildConflict(
  categoryConfig: CategoryConfig,
  aggregate: AttributeAggregate,
  reviews: Review[],
): Conflict | null {
  if (aggregate.positiveReviewIds.length === 0 || aggregate.negativeReviewIds.length === 0) {
    return null;
  }
  const findTags = (ids: string[]) => {
    const tags = new Set<string>();
    for (const id of ids) {
      const review = reviews.find((r) => r.id === id);
      review?.reviewerContextTags.forEach((t) => tags.add(t));
    }
    return Array.from(tags).map((t) => categoryConfig.contextTagLabels[t] ?? t);
  };
  const positiveTags = findTags(aggregate.positiveReviewIds);
  const negativeTags = findTags(aggregate.negativeReviewIds);
  return {
    attribute: aggregate.attribute,
    positiveReviewIds: aggregate.positiveReviewIds,
    negativeReviewIds: aggregate.negativeReviewIds,
    summary: `${positiveTags.join(", ") || "Some reviewers"} found this a good fit, while ${
      negativeTags.join(", ") || "other reviewers"
    } found it a trade-off.`,
  };
}

function matchReasonsFor(
  categoryConfig: CategoryConfig,
  reviews: Review[],
  priorities: PriorityKey[],
  customKeyword: string | null,
): MatchReason[] {
  const reasons: MatchReason[] = [];
  for (const priority of priorities) {
    const def = priorityDefinition(categoryConfig, priority);
    for (const review of reviews) {
      const boosted = review.reviewerContextTags.some((tag) => def.contextBoost.includes(tag));
      const mentionsAttribute = review.attributeMentions.some((m) => m.attribute === def.attribute);
      if (boosted && mentionsAttribute) {
        const tagLabels = review.reviewerContextTags
          .filter((t) => def.contextBoost.includes(t))
          .map((t) => categoryConfig.contextTagLabels[t] ?? t);
        reasons.push({
          reviewId: review.id,
          reason: `Matched because: ${tagLabels.join(", ")}`,
        });
      }
    }
  }
  if (customKeyword) {
    const keyword = customKeyword.toLowerCase().trim();
    if (keyword.length > 0) {
      for (const review of reviews) {
        if (review.text.toLowerCase().includes(keyword)) {
          reasons.push({
            reviewId: review.id,
            reason: `Matched because: mentions "${customKeyword}"`,
            isKeywordMatch: true,
          });
        }
      }
    }
  }
  return reasons;
}

export interface ComputeInsightOptions {
  productId: string;
  priorities: PriorityKey[];
  customKeyword?: string;
  /** Test-only escape hatch (see lib/matching/index.test.ts), defaults to true. */
  requireEligible?: boolean;
}

export async function computeInsight({
  productId,
  priorities,
  customKeyword,
  requireEligible = true,
}: ComputeInsightOptions): Promise<Insight> {
  const product = await getProduct(productId, { requireEligible });
  if (!product) throw new Error(`Unknown product: ${productId}`);
  const reviews = await reviewsForProduct(productId, { requireEligible });
  return computeInsightCore(product, reviews, priorities, customKeyword);
}

/**
 * The actual insight computation, with no database access of its own: takes a product and
 * its reviews already loaded. Pulled out of computeInsight so rankProducts can bulk-fetch
 * every candidate product's data in two queries total and compute insights for all of them
 * in memory, instead of running computeInsight's own two queries once per product (which
 * was fine at fixture scale but becomes thousands of round trips against a catalog of real
 * imported products).
 */
function computeInsightCore(
  product: Product,
  reviews: Review[],
  priorities: PriorityKey[],
  customKeyword?: string,
): Insight {
  const productId = product.id;
  const categoryConfig = getCategoryConfig(product.category);
  const goodFit: AttributeFit[] = [];
  const tradeOffs: AttributeFit[] = [];
  const conflicts: Conflict[] = [];
  const notStated: NotStatedItem[] = [];
  let score = 0;

  const seenAttributes = new Set<AttributeKey>();

  for (const priorityKey of priorities) {
    const def = priorityDefinition(categoryConfig, priorityKey);
    if (seenAttributes.has(def.attribute)) continue;
    seenAttributes.add(def.attribute);

    const aggregate = aggregateAttribute(reviews, def.attribute, def.contextBoost);
    const label = labelForAggregate(aggregate);
    const summary = summaryForAggregate(label, def.label);

    const supportingReviewIds = [
      ...aggregate.positiveReviewIds,
      ...aggregate.negativeReviewIds,
      ...aggregate.mixedReviewIds,
    ];

    const attributeFit: AttributeFit = {
      attribute: def.attribute,
      priorityKey,
      label,
      summary,
      supportingReviewIds,
    };

    if (label === "good_fit") {
      goodFit.push(attributeFit);
      score += aggregate.positiveWeight;
    } else if (label === "trade_off") {
      tradeOffs.push(attributeFit);
      score -= aggregate.negativeWeight;
    } else if (label === "mixed") {
      tradeOffs.push(attributeFit);
      score += aggregate.positiveWeight * 0.5 - aggregate.negativeWeight * 0.5;
      const conflict = buildConflict(categoryConfig, aggregate, reviews);
      if (conflict) conflicts.push(conflict);
    } else {
      notStated.push({
        attribute: def.attribute,
        reason: `Fewer than ${MIN_REVIEWS_FOR_CONFIDENCE} reviews mention ${def.label.toLowerCase()} for this product.`,
      });
    }
  }

  const matchReasons = matchReasonsFor(categoryConfig, reviews, priorities, customKeyword ?? null);

  let overallFitLabel: FitLabel = "mixed";
  if (goodFit.length > 0 && tradeOffs.length === 0) overallFitLabel = "good_fit";
  else if (tradeOffs.length > 0 && goodFit.length === 0) overallFitLabel = "trade_off";
  else if (goodFit.length === 0 && tradeOffs.length === 0) overallFitLabel = "not_enough_reviews";

  const overallSummary =
    overallFitLabel === "not_enough_reviews"
      ? "Not enough reviews on your chosen priorities yet."
      : `${goodFit.length} good fit${goodFit.length === 1 ? "" : "s"}, ${tradeOffs.length} trade-off${
          tradeOffs.length === 1 ? "" : "s"
        } for your priorities.`;

  return {
    productId,
    priorities,
    overallFitLabel,
    overallSummary,
    goodFit,
    tradeOffs,
    conflicts,
    notStated,
    matchReasons,
    score,
  };
}

/**
 * Ranks many products in two database queries total, regardless of how many ids are
 * passed in. Previously this ran computeInsight (two queries each) once per id, which was
 * fine against a handful of fixture products but became thousands of round trips against
 * a real imported catalog (the real-world trigger: /find pages a whole category, which can
 * now be 1,000+ products), slow enough in practice to time out the request.
 */
export async function rankProducts(
  productIds: string[],
  priorities: PriorityKey[],
  customKeyword?: string,
  options?: { requireEligible?: boolean },
): Promise<{ productId: string; insight: Insight }[]> {
  const requireEligible = options?.requireEligible ?? true;

  const productRows = await inBatches(productIds, (chunk) =>
    prisma.product.findMany({
      where: { slug: { in: chunk }, ...(requireEligible ? customerFacingWhere() : {}) },
      include: { images: true },
    }),
  );

  const reviewRows = await inBatches(productRows.map((p) => p.id), (chunk) =>
    prisma.review.findMany({
      where: { productId: { in: chunk }, status: "published" },
      include: { attributeMentions: true, media: true },
      orderBy: { publishedAt: "desc" },
    }),
  );

  const reviewsByProductDbId = new Map<string, DbReview[]>();
  for (const row of reviewRows) {
    const list = reviewsByProductDbId.get(row.productId);
    if (list) list.push(row);
    else reviewsByProductDbId.set(row.productId, [row]);
  }

  const rows = productRows.map((row) => {
    const product = mapProduct(row);
    const reviews = (reviewsByProductDbId.get(row.id) ?? []).map((r) => mapReview(r, row.slug));
    return { productId: row.slug, insight: computeInsightCore(product, reviews, priorities, customKeyword) };
  });

  return rows.sort((a, b) => b.insight.score - a.insight.score);
}
