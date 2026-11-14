import type { Prisma } from "@/lib/generated/prisma/client";
import { prisma } from "@/lib/db";
import { getAllCategoryConfigs } from "@/lib/matching/categories";
import { customerFacingWhere } from "@/lib/matching/eligibility";
import { strongestReviews, type EvidenceInput } from "@/lib/catalog/evidence";
import { formatPrice } from "@/lib/formatPrice";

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

/** Per-product cap applied before the overall cap below, so one heavily-reviewed product
 * cannot crowd out every other product's evidence within the sample. */
const MAX_REVIEWS_PER_PRODUCT_IN_SAMPLE = 2;
/** Hard ceiling on how many review texts are ever sent to the model in one grounding
 * context, and on how many products are described. Measured directly against the real
 * catalog (1,868 eligible products, 14,000+ eligible reviews): sending the whole thing
 * produced a ~280,000-token prompt. These caps are tuned not to the model's 128k context
 * window but to Groq's free-tier rate limit, confirmed empirically at 8,000 tokens per
 * minute total (prompt and completion combined) and identical across every model
 * available on this account, so no amount of context window headroom helps; the budget
 * has to actually be this small. */
const MAX_GROUNDING_REVIEWS = 18;
const MAX_GROUNDING_PRODUCTS = 25;
/** How many keyword matches are fetched before ranking down to MAX_GROUNDING_PRODUCTS. */
const KEYWORD_CANDIDATE_POOL = 400;
/** Below this many keyword matches, the match is too thin to trust as "the relevant
 * products"; fall back to a representative sample instead. */
const MIN_KEYWORD_MATCHES = 5;

const QUERY_STOPWORDS = new Set([
  "the", "and", "for", "with", "that", "this", "have", "need", "want", "looking",
  "something", "good", "best", "which", "what", "who", "are", "was", "were", "from",
  "your", "you", "about", "into", "than", "then", "them", "they", "its", "a", "an",
  "of", "in", "on", "to", "is", "my", "me", "can", "could", "would", "should", "will",
  "just", "like", "really", "very", "also", "any", "some", "more", "most",
]);

function extractQueryKeywords(query: string): string[] {
  return Array.from(
    new Set(
      query
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((word) => word.length >= 3 && !QUERY_STOPWORDS.has(word)),
    ),
  );
}

/**
 * Narrows the catalog to products actually relevant to the shopper's question before
 * anything is sent to the model, instead of describing the entire catalog on every
 * request. Matches the query's keywords against name, brand, category and summary; if
 * that match is too thin to trust (including an empty or keyword-less query), falls back
 * to a representative sample spread across every category, so the assistant still has
 * something real to ground on rather than nothing.
 */
async function selectGroundingProducts(query: string | undefined, baseWhere: Prisma.ProductWhereInput) {
  const keywords = query ? extractQueryKeywords(query) : [];
  if (keywords.length > 0) {
    const matches = await prisma.product.findMany({
      where: {
        ...baseWhere,
        OR: keywords.flatMap((keyword) => [
          { name: { contains: keyword, mode: "insensitive" as const } },
          { brand: { contains: keyword, mode: "insensitive" as const } },
          { category: { contains: keyword, mode: "insensitive" as const } },
          { summary: { contains: keyword, mode: "insensitive" as const } },
        ]),
      },
      orderBy: { id: "asc" },
      take: KEYWORD_CANDIDATE_POOL,
    });
    // Taking the first 25 by id returned laptop bags and memory ahead of the laptop itself
    // for the query "laptop". Rank by where the keywords hit instead: the product name counts
    // most, then brand, then category and summary, and products with more detailed reviews
    // break ties (they give the model more to work with).
    const ranked = matches
      .map((product) => {
        let score = 0;
        for (const keyword of keywords) {
          if (product.name.toLowerCase().includes(keyword)) score += 3;
          if (product.brand.toLowerCase().includes(keyword)) score += 2;
          if (product.category.toLowerCase().includes(keyword)) score += 1;
          if (product.summary.toLowerCase().includes(keyword)) score += 1;
        }
        return { product, score: score + Math.min(2, Math.log10(1 + product.qualifyingReviewCount)) };
      })
      .sort((a, b) => b.score - a.score || a.product.id.localeCompare(b.product.id))
      .slice(0, MAX_GROUNDING_PRODUCTS)
      .map((entry) => entry.product);
    if (matches.length >= MIN_KEYWORD_MATCHES) return ranked;
  }

  const categories = getAllCategoryConfigs().map((c) => c.category);
  const perCategory = Math.max(1, Math.floor(MAX_GROUNDING_PRODUCTS / categories.length));
  const samples = await Promise.all(
    categories.map((category) =>
      prisma.product.findMany({
        where: { ...baseWhere, category },
        orderBy: { id: "asc" },
        take: perCategory,
      }),
    ),
  );
  return samples.flat();
}

/**
 * Selects a bounded, breadth-first sample of reviews rather than truncating in id order
 * (which would silently favor whichever products happen to sort first and never show
 * review 4+ for any one product). Round-robins across products so coverage spreads across
 * as many real products as the cap allows, and within each product prefers reviews that
 * already have attribute-mention evidence (the more analyzable ones) over ones that do not.
 */
function sampleReviewsForGrounding<T extends { productId: string } & EvidenceInput>(reviews: T[]): T[] {
  const byProduct = new Map<string, T[]>();
  for (const review of reviews) {
    const list = byProduct.get(review.productId);
    if (list) list.push(review);
    else byProduct.set(review.productId, [review]);
  }
  for (const list of byProduct.values()) {
    // Strongest evidence first (substantive, high quality score, attribute mentions).
    byProduct.set(list[0].productId, strongestReviews(list, MAX_REVIEWS_PER_PRODUCT_IN_SAMPLE));
  }

  const sampled: T[] = [];
  let round = 0;
  while (sampled.length < MAX_GROUNDING_REVIEWS) {
    let addedThisRound = 0;
    for (const list of byProduct.values()) {
      if (round >= list.length) continue;
      sampled.push(list[round]);
      addedThisRound++;
      if (sampled.length >= MAX_GROUNDING_REVIEWS) break;
    }
    if (addedThisRound === 0) break;
    round++;
  }
  return sampled;
}

/**
 * Row-count caps (MAX_GROUNDING_PRODUCTS, MAX_GROUNDING_REVIEWS) assume a roughly average
 * line length; real catalog data varies enough (some categories' summaries run much
 * longer than others, some review texts are far longer than the sampled average) that a
 * row count alone was not a reliable guarantee against Groq's real tokenizer in
 * production: the same caps that fit comfortably for one query's selection produced a
 * "Request too large" rejection for another. This is a hard backstop on the actual
 * serialized character length, applied after the row caps, truncating by whole lines
 * (never mid-line) so the budget is enforced regardless of which specific rows get
 * selected.
 */
function takeWithinCharBudget(lines: string[], maxChars: number): string[] {
  const kept: string[] = [];
  let total = 0;
  for (const line of lines) {
    const next = total + line.length + 1;
    if (next > maxChars) break;
    kept.push(line);
    total = next;
  }
  return kept;
}

const MAX_PRODUCT_LINES_CHARS = 7000;
const MAX_REVIEW_LINES_CHARS = 9000;

export async function buildGroundingContext(query?: string): Promise<string> {
  const categoryLines = getAllCategoryConfigs()
    .map((c) => `${c.category}: priorities = ${c.priorities.map((p) => p.key).join(", ")}`)
    .join("\n");

  const products = await selectGroundingProducts(query, customerFacingWhere());
  const isFullCatalogSample = !query || products.length === 0;

  const allProductLines = products.map(
    (p) => `[${p.slug}] ${p.name} (${p.brand}, ${p.category}), ${formatPrice(p)}. ${p.summary}`,
  );
  const productLines = takeWithinCharBudget(allProductLines, MAX_PRODUCT_LINES_CHARS).join("\n");

  const disallowedProviders = await allowedForAiProcessing();
  const reviews = await prisma.review.findMany({
    where: {
      product: { slug: { in: products.map((p) => p.slug) } },
      ...(disallowedProviders ? { sourceProvider: { notIn: [...disallowedProviders] } } : {}),
    },
    include: { attributeMentions: true, product: { select: { slug: true } } },
    orderBy: { id: "asc" },
  });

  const sampledReviews = sampleReviewsForGrounding(reviews);

  const allReviewLines = sampledReviews.map((r) => {
    const mentions = r.attributeMentions
      .map((m) => `${m.attribute}:${m.polarity} (${m.note})`)
      .join("; ");
    const tags = JSON.parse(r.reviewerContextTagsJson) as string[];
    return `[${r.id}] product=${r.product.slug} source=${r.sourceType}/${r.disclosure} context=[${tags.join(", ") || "none"}] :: "${r.text}" :: attributes: ${mentions || "none"}`;
  });
  const keptReviewLines = takeWithinCharBudget(allReviewLines, MAX_REVIEW_LINES_CHARS);
  const reviewLines = keptReviewLines.join("\n");
  const omittedCount = reviews.length - keptReviewLines.length;

  return [
    "CATEGORIES AND PRIORITIES",
    categoryLines,
    "",
    `PRODUCTS (published, real, verified U.S. availability only${isFullCatalogSample ? "; a representative sample across categories, not the full catalog" : "; narrowed to what matches the shopper's question"})`,
    productLines,
    "",
    `REVIEWS (one per line${omittedCount > 0 ? `; a ${MAX_REVIEWS_PER_PRODUCT_IN_SAMPLE}-per-product, ${MAX_GROUNDING_REVIEWS}-total sample of this selection's real reviews, not the full set; say so if asked about total review counts` : ""})`,
    reviewLines,
  ].join("\n");
}

export async function buildValidIdSets(): Promise<{ productSlugs: Set<string>; reviewIds: Set<string> }> {
  const disallowedProviders = await allowedForAiProcessing();
  const [products, reviews] = await Promise.all([
    prisma.product.findMany({ where: customerFacingWhere(), select: { slug: true } }),
    prisma.review.findMany({
      where: {
        product: customerFacingWhere(),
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
