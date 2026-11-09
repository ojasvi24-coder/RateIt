import { prisma } from "@/lib/db";
import headphonesConfig from "@/data/categories/headphones.json";
import runningShoesConfig from "@/data/categories/running-shoes.json";
import type { CategoryConfig } from "@/lib/types";

const categoryConfigs: CategoryConfig[] = [
  headphonesConfig as CategoryConfig,
  runningShoesConfig as CategoryConfig,
];

/**
 * Compact text serialization of the full published catalog for the assistant's system
 * prompt. Rebuilt per request from the live database (not static JSON), so the assistant
 * always sees whatever has actually been ingested and published, including any real data
 * added later through /admin/import. Deterministic ordering (by id) so it stays a stable
 * prompt-cache prefix between requests that happen to run close together.
 */
/**
 * Providers whose source rule marks aiProcessingAllowed=false (set in /admin, persisted in
 * SourceRule) are excluded here, not just documented: a rule change takes effect on every
 * AI surface (this grounding context, and buildValidIdSets below for citation validity)
 * the next time it is read, with no code change needed. Providers with no row yet default
 * to allowed, same as the Prisma column default, so an adapter added before its SourceRule
 * is seeded does not silently vanish from the assistant.
 */
async function allowedForAiProcessing(): Promise<Set<string> | null> {
  const rules = await prisma.sourceRule.findMany({ select: { provider: true, aiProcessingAllowed: true } });
  const disallowed = new Set(rules.filter((r) => !r.aiProcessingAllowed).map((r) => r.provider));
  return disallowed.size > 0 ? disallowed : null;
}

/**
 * Same source-rule gate as above, for callers that already have a list of Review objects
 * (mapped through lib/matching, which does not expose sourceProvider) instead of running
 * their own Prisma query: productSummary.ts and compareRecommendation.ts use this to drop
 * any review whose source is not permitted for AI processing before it reaches a prompt,
 * without affecting what reviewsForProduct returns for display or rule-based matching.
 */
export async function disallowedReviewIds(productSlug?: string): Promise<Set<string>> {
  const disallowed = await allowedForAiProcessing();
  if (!disallowed) return new Set();
  const rows = await prisma.review.findMany({
    where: {
      sourceProvider: { in: [...disallowed] },
      ...(productSlug ? { product: { slug: productSlug } } : {}),
    },
    select: { id: true },
  });
  return new Set(rows.map((r) => r.id));
}

export async function buildGroundingContext(): Promise<string> {
  const categoryLines = categoryConfigs
    .map((c) => `${c.category}: priorities = ${c.priorities.map((p) => p.key).join(", ")}`)
    .join("\n");

  const products = await prisma.product.findMany({
    where: { status: "published" },
    orderBy: { id: "asc" },
  });

  const productLines = products
    .map(
      (p) =>
        `[${p.slug}] ${p.name} (${p.brand}, ${p.category}), ${p.priceText ?? "price not stated"}. ${p.summary}`,
    )
    .join("\n");

  const disallowedProviders = await allowedForAiProcessing();
  const reviews = await prisma.review.findMany({
    where: {
      product: { status: "published" },
      ...(disallowedProviders ? { sourceProvider: { notIn: [...disallowedProviders] } } : {}),
    },
    include: { attributeMentions: true, product: { select: { slug: true } } },
    orderBy: { id: "asc" },
  });

  const reviewLines = reviews
    .map((r) => {
      const mentions = r.attributeMentions
        .map((m) => `${m.attribute}:${m.polarity} (${m.note})`)
        .join("; ");
      const tags = JSON.parse(r.reviewerContextTagsJson) as string[];
      return `[${r.id}] product=${r.product.slug} source=${r.sourceType}/${r.disclosure} context=[${tags.join(", ") || "none"}] :: "${r.text}" :: attributes: ${mentions || "none"}`;
    })
    .join("\n");

  return [
    "CATEGORIES AND PRIORITIES",
    categoryLines,
    "",
    "PRODUCTS (status=published only)",
    productLines,
    "",
    "REVIEWS (one per line)",
    reviewLines,
  ].join("\n");
}

export async function buildValidIdSets(): Promise<{ productSlugs: Set<string>; reviewIds: Set<string> }> {
  const disallowedProviders = await allowedForAiProcessing();
  const [products, reviews] = await Promise.all([
    prisma.product.findMany({ where: { status: "published" }, select: { slug: true } }),
    prisma.review.findMany({
      where: {
        product: { status: "published" },
        ...(disallowedProviders ? { sourceProvider: { notIn: [...disallowedProviders] } } : {}),
      },
      select: { id: true },
    }),
  ]);
  return {
    productSlugs: new Set(products.map((p) => p.slug)),
    reviewIds: new Set(reviews.map((r) => r.id)),
  };
}
