import "dotenv/config";
import { prisma } from "../lib/db";
import { getCategoryConfig, isKnownCategory } from "../lib/matching/categories";
import { extractAttributeMentions } from "../lib/matching/attributeExtraction";

/**
 * One-time backfill for reviews published before lib/datasets/publish.ts started running
 * extractAttributeMentions on every new review. Idempotent: a review that already has at
 * least one ReviewAttributeMention row is left untouched, so this is safe to re-run.
 *
 * Usage:
 *   npx tsx scripts/backfill-attribute-mentions.ts <sourceProvider> [<sourceProvider> ...]
 */
async function main(): Promise<void> {
  const providers = process.argv.slice(2);
  if (providers.length === 0) {
    console.error("Usage: npx tsx scripts/backfill-attribute-mentions.ts <sourceProvider> [<sourceProvider> ...]");
    process.exitCode = 1;
    return;
  }

  const reviews = await prisma.review.findMany({
    where: { sourceProvider: { in: providers } },
    include: { product: { select: { category: true } }, attributeMentions: { select: { id: true } } },
  });
  console.error(`Found ${reviews.length} reviews for providers: ${providers.join(", ")}`);

  let skippedHasMentions = 0;
  let skippedUnknownCategory = 0;
  let reviewsWithNoMatch = 0;
  let reviewsExtracted = 0;
  const allMentions: { reviewId: string; attribute: string; polarity: string; note: string }[] = [];

  for (const review of reviews) {
    if (review.attributeMentions.length > 0) {
      skippedHasMentions++;
      continue;
    }
    if (!isKnownCategory(review.product.category)) {
      skippedUnknownCategory++;
      continue;
    }
    const mentions = extractAttributeMentions(
      review.text,
      review.rating ?? undefined,
      review.ratingScale ?? undefined,
      getCategoryConfig(review.product.category),
    );
    if (mentions.length === 0) {
      reviewsWithNoMatch++;
      continue;
    }
    for (const m of mentions) {
      allMentions.push({ reviewId: review.id, attribute: m.attribute, polarity: m.polarity, note: m.note });
    }
    reviewsExtracted++;
  }

  if (allMentions.length > 0) {
    await prisma.reviewAttributeMention.createMany({ data: allMentions });
  }

  console.log(
    JSON.stringify(
      {
        totalReviews: reviews.length,
        skippedHasMentions,
        skippedUnknownCategory,
        reviewsWithNoMatch,
        reviewsExtracted,
        mentionsCreated: allMentions.length,
      },
      null,
      2,
    ),
  );
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? (error.stack ?? error.message) : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
