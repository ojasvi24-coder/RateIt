import "dotenv/config";
import { prisma } from "../lib/db";
import { classifyProductCategory } from "../lib/matching/productCategoryClassifier";
import { getCategoryConfig, isKnownCategory } from "../lib/matching/categories";
import { extractAttributeMentions } from "../lib/matching/attributeExtraction";

const DEFAULT_CATEGORY = "electronics";

/**
 * One-time fix for every walmart_promptcloud product, which the import script originally
 * hardcoded as "electronics" (this dataset has no category column at all). Reclassifies by
 * title keyword, and regenerates each reclassified product's ReviewAttributeMention rows
 * under the new category's own vocabulary (electronics.json's attribute names like
 * "performance"/"display" mean nothing under, say, home_kitchen's config, so leaving them
 * in place would silently orphan that evidence). Idempotent: re-running classifies the
 * same way and only touches products whose category actually changes.
 */
async function main(): Promise<void> {
  const products = await prisma.product.findMany({
    where: { status: "published", reviews: { some: { sourceProvider: "walmart_promptcloud" } } },
    select: { id: true, slug: true, name: true, category: true },
  });
  console.error(`Found ${products.length} Walmart products.`);

  const reclassified: Record<string, number> = {};
  let unchanged = 0;
  let mentionsRemoved = 0;
  let mentionsAdded = 0;

  for (const product of products) {
    const newCategory = classifyProductCategory(product.name, DEFAULT_CATEGORY);
    if (newCategory === product.category) {
      unchanged++;
      continue;
    }

    await prisma.product.update({ where: { id: product.id }, data: { category: newCategory } });
    reclassified[newCategory] = (reclassified[newCategory] ?? 0) + 1;

    const reviews = await prisma.review.findMany({
      where: { productId: product.id },
      select: { id: true, text: true, rating: true, ratingScale: true },
    });

    const removed = await prisma.reviewAttributeMention.deleteMany({
      where: { reviewId: { in: reviews.map((r) => r.id) } },
    });
    mentionsRemoved += removed.count;

    if (isKnownCategory(newCategory)) {
      const categoryConfig = getCategoryConfig(newCategory);
      const newMentions: { reviewId: string; attribute: string; polarity: string; note: string }[] = [];
      for (const review of reviews) {
        const mentions = extractAttributeMentions(
          review.text,
          review.rating ?? undefined,
          review.ratingScale ?? undefined,
          categoryConfig,
        );
        for (const m of mentions) {
          newMentions.push({ reviewId: review.id, attribute: m.attribute, polarity: m.polarity, note: m.note });
        }
      }
      if (newMentions.length > 0) {
        await prisma.reviewAttributeMention.createMany({ data: newMentions });
        mentionsAdded += newMentions.length;
      }
    }
  }

  console.log(
    JSON.stringify(
      { totalProducts: products.length, unchanged, reclassified, mentionsRemoved, mentionsAdded },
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
