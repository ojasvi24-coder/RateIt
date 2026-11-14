import "server-only";
import { createHash } from "node:crypto";
import { prisma } from "@/lib/db";
import { customerFacingWhere } from "@/lib/matching/eligibility";
import { getCategoryConfig, isKnownCategory } from "@/lib/matching/categories";
import { extractAttributeMentions } from "@/lib/matching/attributeExtraction";
import { computeReviewQualityScore } from "@/lib/matching/reviewQuality";
import { countDistinctSubstantive } from "@/lib/catalog/reviewSubstance";
import { invalidateForProduct } from "@/lib/cache/invalidate";
import { COMMUNITY_SOURCE_NAME, COMMUNITY_SOURCE_PROVIDER, validateCommunityReview } from "@/lib/community/validation";
import { isSubstantiveReview } from "@/lib/catalog/reviewSubstance";

/**
 * Community review writes, each scoped to one product and one review. A write touches:
 *   1. one read of the product with its published review texts (needed to recount),
 *   2. one transaction: the review row (and its attribute mentions) plus the product's recount
 *      and review-data version bump.
 * No catalog scan, no per-review loop, no background job. Reads of a page of reviews are separate
 * (listCommunityReviews), fetched only when asked for.
 */

export interface CommunityReviewDto {
  id: string;
  rating: number;
  text: string;
  sourceName: string;
  createdAt: string;
  editedAt: string | null;
  mine: boolean;
  countsTowardComparisons: boolean;
  /** The author's chosen name, or null when they posted anonymously. */
  authorName: string | null;
}

/** Who is writing and what they agreed to. */
export interface WriteMeta {
  userId: string | null;
  /** Shown on the review; null posts anonymously. */
  authorName: string | null;
}
const ANONYMOUS_META: WriteMeta = { userId: null, authorName: null };

export type WriteError = "not_found" | "already_reviewed" | "no_review" | "invalid";
export type WriteResult<T> = { ok: true; value: T } | { ok: false; error: WriteError; message?: string; field?: "rating" | "text" };

function contentHash(productId: string, authorKey: string): string {
  return createHash("sha256").update(`${productId}|${COMMUNITY_SOURCE_PROVIDER}|${authorKey}`).digest("hex");
}

function toDto(row: { id: string; rating: number | null; text: string; publishedAt: Date | null; updatedAt: Date | null; authorName?: string | null }, mine: boolean): CommunityReviewDto {
  return {
    id: row.id,
    rating: row.rating ?? 0,
    text: row.text,
    sourceName: COMMUNITY_SOURCE_NAME,
    createdAt: (row.publishedAt ?? new Date()).toISOString(),
    editedAt: row.updatedAt ? row.updatedAt.toISOString() : null,
    mine,
    countsTowardComparisons: isSubstantiveReview(row.text),
    authorName: row.authorName ?? null,
  };
}

async function loadProduct(slug: string) {
  return prisma.product.findFirst({
    where: { slug, ...customerFacingWhere() },
    select: {
      id: true,
      slug: true,
      category: true,
      reviews: { where: { status: "published" }, select: { id: true, text: true, authorKey: true } },
    },
  });
}

function mentionsFor(category: string, text: string, rating: number) {
  return isKnownCategory(category) ? extractAttributeMentions(text, rating, 5, getCategoryConfig(category)) : [];
}

function qualityFor(text: string, mentionCount: number): number {
  return computeReviewQualityScore({ text, attributeMentionCount: mentionCount, verifiedPurchase: null, helpfulVotes: null, siblingNormalizedTexts: [] });
}

export async function createCommunityReview(slug: string, authorKey: string, input: unknown, meta: WriteMeta = ANONYMOUS_META): Promise<WriteResult<CommunityReviewDto>> {
  const valid = validateCommunityReview(input);
  if (!valid.ok) return { ok: false, error: "invalid", message: valid.error, field: valid.field };

  const product = await loadProduct(slug);
  if (!product) return { ok: false, error: "not_found" };
  if (product.reviews.some((r) => r.authorKey === authorKey)) {
    return { ok: false, error: "already_reviewed", message: "You already reviewed this product. You can edit or delete your review." };
  }

  const mentions = mentionsFor(product.category, valid.text, valid.rating);
  const nextTexts = [...product.reviews.map((r) => ({ text: r.text })), { text: valid.text }];
  try {
    const [row] = await prisma.$transaction([
      prisma.review.create({
        data: {
          productId: product.id,
          sourceProvider: COMMUNITY_SOURCE_PROVIDER,
          sourceType: "community",
          sourceName: COMMUNITY_SOURCE_NAME,
          authorKey,
          userId: meta.userId,
          authorName: meta.authorName,
          rating: valid.rating,
          ratingScale: 5,
          text: valid.text,
          verifiedPurchase: null,
          qualityScore: qualityFor(valid.text, mentions.length),
          publishedAt: new Date(),
          contentHash: contentHash(product.id, authorKey),
          attributeMentions: { create: mentions.map((m) => ({ attribute: m.attribute, polarity: m.polarity, note: m.note })) },
        },
      }),
      prisma.product.update({
        where: { id: product.id },
        data: { qualifyingReviewCount: countDistinctSubstantive(nextTexts), reviewVersion: { increment: 1 }, eligibilityCheckedAt: new Date() },
        select: { id: true },
      }),
    ]);
    await invalidateForProduct(product.slug, product.category);
    return { ok: true, value: toDto(row, true) };
  } catch (error) {
    // The unique (productId, authorKey) index is the real guarantee: two simultaneous submits
    // from one browser cannot both succeed.
    if ((error as { code?: string }).code === "P2002") {
      return { ok: false, error: "already_reviewed", message: "You already reviewed this product. You can edit or delete your review." };
    }
    throw error;
  }
}

export async function updateCommunityReview(slug: string, authorKey: string, input: unknown, meta?: Pick<WriteMeta, "authorName">): Promise<WriteResult<CommunityReviewDto>> {
  const valid = validateCommunityReview(input);
  if (!valid.ok) return { ok: false, error: "invalid", message: valid.error, field: valid.field };

  const product = await loadProduct(slug);
  if (!product) return { ok: false, error: "not_found" };
  const mine = product.reviews.find((r) => r.authorKey === authorKey);
  if (!mine) return { ok: false, error: "no_review", message: "You have not reviewed this product." };

  const mentions = mentionsFor(product.category, valid.text, valid.rating);
  const nextTexts = product.reviews.map((r) => ({ text: r.id === mine.id ? valid.text : r.text }));
  const [, row] = await prisma.$transaction([
    prisma.reviewAttributeMention.deleteMany({ where: { reviewId: mine.id } }),
    prisma.review.update({
      where: { id: mine.id },
      data: {
        rating: valid.rating,
        text: valid.text,
        qualityScore: qualityFor(valid.text, mentions.length),
        updatedAt: new Date(),
        ...(meta ? { authorName: meta.authorName } : {}),
        attributeMentions: { create: mentions.map((m) => ({ attribute: m.attribute, polarity: m.polarity, note: m.note })) },
      },
    }),
    prisma.product.update({
      where: { id: product.id },
      data: { qualifyingReviewCount: countDistinctSubstantive(nextTexts), reviewVersion: { increment: 1 }, eligibilityCheckedAt: new Date() },
      select: { id: true },
    }),
  ]);
  await invalidateForProduct(product.slug, product.category);
  return { ok: true, value: toDto(row, true) };
}

export async function deleteCommunityReview(slug: string, authorKey: string): Promise<WriteResult<{ deleted: true }>> {
  const product = await loadProduct(slug);
  if (!product) return { ok: false, error: "not_found" };
  const mine = product.reviews.find((r) => r.authorKey === authorKey);
  if (!mine) return { ok: false, error: "no_review", message: "You have not reviewed this product." };

  const nextTexts = product.reviews.filter((r) => r.id !== mine.id).map((r) => ({ text: r.text }));
  await prisma.$transaction([
    // Attribute mentions are removed by the foreign key's cascade.
    prisma.review.delete({ where: { id: mine.id } }),
    prisma.product.update({
      where: { id: product.id },
      data: { qualifyingReviewCount: countDistinctSubstantive(nextTexts), reviewVersion: { increment: 1 }, eligibilityCheckedAt: new Date() },
      select: { id: true },
    }),
  ]);
  await invalidateForProduct(product.slug, product.category);
  return { ok: true, value: { deleted: true } };
}

/** A moderator hides (or restores) any community review. Hidden reviews leave every read path. */
export async function moderateCommunityReview(reviewId: string, action: "hide" | "unhide"): Promise<WriteResult<{ status: string }>> {
  const review = await prisma.review.findFirst({
    where: { id: reviewId, sourceProvider: COMMUNITY_SOURCE_PROVIDER },
    select: { id: true, product: { select: { id: true, slug: true, category: true } } },
  });
  if (!review) return { ok: false, error: "not_found" };
  const status = action === "hide" ? "hidden" : "published";
  await prisma.review.update({ where: { id: review.id }, data: { status }, select: { id: true } });
  const remaining = await prisma.review.findMany({ where: { productId: review.product.id, status: "published" }, select: { text: true } });
  await prisma.product.update({
    where: { id: review.product.id },
    data: { qualifyingReviewCount: countDistinctSubstantive(remaining), reviewVersion: { increment: 1 }, eligibilityCheckedAt: new Date() },
    select: { id: true },
  });
  await invalidateForProduct(review.product.slug, review.product.category);
  return { ok: true, value: { status } };
}

/** One page of this product's community reviews, newest first, with the caller's own marked. */
export async function listCommunityReviews(productId: string, authorKey: string | null, page: number, pageSize: number) {
  const rows = await prisma.review.findMany({
    where: { productId, sourceProvider: COMMUNITY_SOURCE_PROVIDER, status: "published" },
    orderBy: { publishedAt: "desc" },
    skip: page * pageSize,
    take: pageSize + 1,
    select: { id: true, rating: true, text: true, publishedAt: true, updatedAt: true, authorKey: true, authorName: true },
  });
  const hasMore = rows.length > pageSize;
  return {
    reviews: rows.slice(0, pageSize).map((r) => toDto(r, authorKey !== null && r.authorKey === authorKey)),
    hasMore,
  };
}
