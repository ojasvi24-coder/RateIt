import "server-only";
import { prisma } from "@/lib/db";
import { computeAggregateRating } from "@/lib/ratings";
import { getCategoryConfig } from "@/lib/matching/categories";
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
type DbReview = Prisma.ReviewGetPayload<{ include: { attributeMentions: true } }>;

function mapProduct(row: DbProduct): Product {
  return {
    id: row.slug,
    name: row.name,
    brand: row.brand,
    priceText: row.priceText,
    summary: row.summary,
    category: row.category as CategoryId,
    status: row.status as "draft" | "published",
    specs: row.specsJson ? (JSON.parse(row.specsJson) as Record<string, string>) : null,
    images: row.images.map((img) => ({
      id: img.id,
      url: img.url,
      kind: img.kind as "official" | "customer" | "placeholder",
      attribution: img.attribution,
      sourceUrl: img.sourceUrl,
      verified: img.verified,
    })),
  };
}

function mapReview(row: DbReview, productSlug: string): Review {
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
  };
}

export async function getProduct(slug: string): Promise<Product | null> {
  const row = await prisma.product.findUnique({ where: { slug }, include: { images: true } });
  return row ? mapProduct(row) : null;
}

export async function productsForCategory(
  categoryId: CategoryId,
  options?: { includeDrafts?: boolean },
): Promise<Product[]> {
  const rows = await prisma.product.findMany({
    where: { category: categoryId, status: options?.includeDrafts ? undefined : "published" },
    orderBy: { name: "asc" },
    include: { images: true },
  });
  return rows.map(mapProduct);
}

export async function reviewsForProduct(slug: string): Promise<Review[]> {
  const product = await prisma.product.findUnique({ where: { slug } });
  if (!product) return [];
  const rows = await prisma.review.findMany({
    where: { productId: product.id },
    include: { attributeMentions: true },
    orderBy: { publishedAt: "desc" },
  });
  return rows.map((r) => mapReview(r, slug));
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

function reviewWeight(review: Review, contextBoost: string[]): number {
  const boosted = review.reviewerContextTags.some((tag) => contextBoost.includes(tag));
  return boosted ? BASE_WEIGHT + CONTEXT_BOOST_WEIGHT : BASE_WEIGHT;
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
}

export async function computeInsight({
  productId,
  priorities,
  customKeyword,
}: ComputeInsightOptions): Promise<Insight> {
  const product = await getProduct(productId);
  if (!product) throw new Error(`Unknown product: ${productId}`);
  const categoryConfig = getCategoryConfig(product.category);
  const reviews = await reviewsForProduct(productId);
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

export async function rankProducts(
  productIds: string[],
  priorities: PriorityKey[],
  customKeyword?: string,
): Promise<{ productId: string; insight: Insight }[]> {
  const rows = await Promise.all(
    productIds.map(async (productId) => ({
      productId,
      insight: await computeInsight({ productId, priorities, customKeyword }),
    })),
  );
  return rows.sort((a, b) => b.insight.score - a.insight.score);
}
