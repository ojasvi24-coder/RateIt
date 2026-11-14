import { generateText, Output } from "ai";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { mapReview } from "@/lib/matching";
import { aiBlockedProviders } from "@/lib/catalog/aiPolicy";
import { strongestReviews } from "@/lib/catalog/evidence";
import { selectComparisonExcerpts, truncateExcerpt } from "@/lib/catalog/comparison";
import { formatPrice, priceDisplayLabel } from "@/lib/formatPrice";
import { PRODUCT_SUMMARY_PROMPTS, resolvePromptVersion, type PromptVersion } from "@/lib/assistant/prompts";
import { PRIMARY_MODEL, generateWithFallback } from "@/lib/assistant/llm";
import type { Product, Review } from "@/lib/types";


/** v1 (the earlier prompt) sampled 20 reviews at up to 500 characters each. */
const V1_MAX_REVIEWS = 20;
const V1_MAX_REVIEW_CHARS = 500;
/** v2 sends a small set of the strongest excerpts: enough to ground one strength and one
 * drawback, small enough to stay inside the free tier's token limits. */
const V2_MAX_EXCERPTS = 8;

const SummarySchemaV1 = z.object({
  pros: z.array(z.string()).max(3).describe("The most important recurring positives, each under 12 words."),
  cons: z.array(z.string()).max(3).describe("The most important recurring negatives, each under 12 words."),
  recurringComplaints: z
    .array(z.string())
    .max(2)
    .describe("Specific complaints that show up in more than one review, if any, each under 12 words."),
  bestFitUseCases: z
    .array(z.string())
    .max(2)
    .describe("Who or what situation this product fits best, based only on the reviews given."),
  supportingReviewIds: z.array(z.string()).describe("Review ids from the data that back up this summary. Never invent an id."),
  notEnoughData: z.boolean().describe("True if there are too few reviews to summarize confidently."),
});

const SummarySchemaV2 = z.object({
  strength: z.string().describe("One concrete strength, one sentence under 25 words, attributed to reviewers."),
  drawback: z.string().describe("One meaningful drawback or limitation, one sentence under 25 words, attributed to reviewers."),
  evidenceNote: z
    .string()
    .nullable()
    .describe("One short sentence naming a specific claim no excerpt covers, or null."),
  supportingReviewIds: z.array(z.string()).describe("Review ids copied exactly from the excerpts. Never invent an id."),
});

export interface ProductSummaryResult {
  pros: string[];
  cons: string[];
  recurringComplaints: string[];
  bestFitUseCases: string[];
  supportingReviewIds: string[];
  notEnoughData: boolean;
  /** Present for v2 summaries: a specific claim the excerpts do not cover. */
  evidenceNote: string | null;
  promptVersion: PromptVersion;
  /** Product.reviewVersion this summary was built from. */
  reviewVersion: number;
  generatedAt: string;
  cached: boolean;
}

type SummaryPayload = Omit<ProductSummaryResult, "generatedAt" | "cached">;
/** What runProductSummary returns: the model's part, before the version it was built from is added. */
type ModelSummary = Omit<SummaryPayload, "reviewVersion">;

function parseCachedPayload(payload: string): SummaryPayload | null {
  try {
    const parsed = JSON.parse(payload) as Partial<SummaryPayload>;
    return {
      pros: parsed.pros ?? [],
      cons: parsed.cons ?? [],
      recurringComplaints: parsed.recurringComplaints ?? [],
      bestFitUseCases: parsed.bestFitUseCases ?? [],
      supportingReviewIds: parsed.supportingReviewIds ?? [],
      notEnoughData: parsed.notEnoughData ?? false,
      evidenceNote: parsed.evidenceNote ?? null,
      // Summaries written before prompt versions existed came from the v1 prompt.
      promptVersion: parsed.promptVersion ?? "v1",
      reviewVersion: parsed.reviewVersion ?? 0,
    };
  } catch {
    return null;
  }
}

function catalogFactsLine(product: Product): string {
  const label = priceDisplayLabel(product);
  const specs = product.specs
    ? Object.entries(product.specs)
        .slice(0, 8)
        .map(([k, v]) => `${k}: ${v}`)
        .join("; ")
    : "none on file";
  return `Name: ${product.name} | Brand: ${product.brand} | Price: ${formatPrice(product)}${label ? ` (${label})` : ""} | Specs: ${specs}`;
}

export interface SummaryInput {
  userMessage: string;
  validIds: Set<string>;
}

/** What the model is shown for one product. Exported so the evaluation script sends exactly
 * what the app sends. */
export function buildSummaryInput(product: Product, reviews: Review[], version: PromptVersion): SummaryInput {
  if (version === "v1") {
    const sampled = strongestReviews(reviews, V1_MAX_REVIEWS);
    const lines = sampled
      .map((r) => {
        const mentions = r.attributeMentions.map((m) => `${m.attribute}:${m.polarity}`).join(", ");
        return `[${r.id}] "${truncateExcerpt(r.text, V1_MAX_REVIEW_CHARS)}" (attributes: ${mentions || "none"})`;
      })
      .join("\n");
    return {
      userMessage: `Product: ${product.name} by ${product.brand} (${product.category}).\n\nReviews:\n${lines}`,
      validIds: new Set(sampled.map((r) => r.id)),
    };
  }
  const excerpts = selectComparisonExcerpts(
    reviews.map((r) => ({
      id: r.id,
      text: r.text,
      rating: r.rating,
      ratingScale: r.ratingScale,
      sourceType: r.sourceType,
      verifiedPurchase: r.verifiedPurchase,
      helpfulVotes: r.helpfulVotes,
      qualityScore: r.qualityScore,
      attributeMentions: r.attributeMentions,
    })),
    new Set<string>(),
    V2_MAX_EXCERPTS,
  );
  const lines = excerpts
    .map((e) => {
      const r = reviews.find((x) => x.id === e.id) as Review;
      const stars = r.rating != null && r.ratingScale ? `${Math.round((r.rating / r.ratingScale) * 5)} of 5 stars` : "unrated";
      return `  [${e.id}] (${stars}${r.verifiedPurchase ? ", verified purchase" : ""}) "${truncateExcerpt(e.text)}"`;
    })
    .join("\n");
  return {
    userMessage: `CATALOG FACTS: ${catalogFactsLine(product)}\nDetailed reviews on file: ${reviews.length}\nREVIEW EXCERPTS:\n${lines}`,
    validIds: new Set(excerpts.map((e) => e.id)),
  };
}

/** Runs one summary through the model with no caching. Returns null on any failure. */
export async function runProductSummary(
  product: Product,
  reviews: Review[],
  version: PromptVersion,
): Promise<ModelSummary | null> {
  const input = buildSummaryInput(product, reviews, version);
  try {
    const common = {
      maxOutputTokens: 700,
      providerOptions: { groq: { reasoningEffort: "low" as const } },
      system: PRODUCT_SUMMARY_PROMPTS[version],
      prompt: input.userMessage,
    };
    if (version === "v1") {
      const { value: result } = await generateWithFallback((model) =>
        generateText({ ...common, model, output: Output.object({ schema: SummarySchemaV1 }) }),
      );
      const p = result.output;
      if (!p) return null;
      return {
        pros: p.pros,
        cons: p.cons,
        recurringComplaints: p.recurringComplaints,
        bestFitUseCases: p.bestFitUseCases,
        supportingReviewIds: p.supportingReviewIds.filter((id) => input.validIds.has(id)),
        notEnoughData: p.notEnoughData,
        evidenceNote: null,
        promptVersion: "v1",
      };
    }
    const { value: result } = await generateWithFallback((model) =>
      generateText({ ...common, model, output: Output.object({ schema: SummarySchemaV2 }) }),
    );
    const p = result.output;
    if (!p) return null;
    return {
      pros: p.strength.trim() ? [p.strength.trim()] : [],
      cons: p.drawback.trim() ? [p.drawback.trim()] : [],
      recurringComplaints: [],
      bestFitUseCases: [],
      supportingReviewIds: p.supportingReviewIds.filter((id) => input.validIds.has(id)),
      notEnoughData: false,
      evidenceNote: p.evidenceNote?.trim() ? p.evidenceNote.trim() : null,
      promptVersion: "v2",
    };
  } catch (error) {
    console.error(`product summary generation failed for ${product.id}`, error);
    return null;
  }
}

export interface SummarySource {
  product: Product;
  dbId: string;
  /** Product.reviewVersion: changes on every community-review write for this product. */
  reviewVersion: number;
  qualifyingReviewCount: number;
  /** The product's stored summary, loaded together with the product row the page already read. */
  cached: { payload: string; reviewCountAtGen: number; generatedAt: Date } | null;
}

/** How many of a product's strongest reviews a summary is built from on a cache miss. */
const SUMMARY_REVIEW_FETCH = 40;

/**
 * The AI summary for one product, from the row the page already loaded. A stored summary is
 * reused, at no extra database query and no model call, while the prompt version, the product's
 * review-data version and its qualifying-review count all still match; any community write for
 * this product changes the version and so makes exactly this product's summary stale. On a miss a
 * bounded set of the product's strongest reviews is fetched, the model is called once, and the
 * result is stored. Returns null if there is nothing usable and the model cannot be reached; the
 * rest of the product page never depends on it.
 */
export async function getProductSummary(source: SummarySource): Promise<ProductSummaryResult | null> {
  const version = resolvePromptVersion("productSummary");

  if (source.cached) {
    const parsed = parseCachedPayload(source.cached.payload);
    if (
      parsed &&
      parsed.promptVersion === version &&
      parsed.reviewVersion === source.reviewVersion &&
      source.cached.reviewCountAtGen === source.qualifyingReviewCount
    ) {
      return { ...parsed, generatedAt: source.cached.generatedAt.toISOString(), cached: true };
    }
  }

  if (!process.env.GROQ_API_KEY) return null;

  const blocked = await aiBlockedProviders();
  const rows = await prisma.review.findMany({
    where: { productId: source.dbId, status: "published", ...(blocked.size > 0 ? { sourceProvider: { notIn: [...blocked] } } : {}) },
    orderBy: [{ qualityScore: { sort: "desc", nulls: "last" } }, { publishedAt: "desc" }],
    take: SUMMARY_REVIEW_FETCH,
    include: { attributeMentions: true },
  });
  if (rows.length === 0) return null;
  const reviews = rows.map((row) => mapReview({ ...row, media: [] }, source.product.id));

  const result = await runProductSummary(source.product, reviews, version);
  if (!result) return null;
  const payload: SummaryPayload = { ...result, reviewVersion: source.reviewVersion };

  const now = new Date();
  await prisma.productAiSummary.upsert({
    where: { productId: source.dbId },
    update: { model: PRIMARY_MODEL, payload: JSON.stringify(payload), reviewCountAtGen: source.qualifyingReviewCount, generatedAt: now },
    create: { productId: source.dbId, model: PRIMARY_MODEL, payload: JSON.stringify(payload), reviewCountAtGen: source.qualifyingReviewCount, generatedAt: now },
  });
  return { ...payload, generatedAt: now.toISOString(), cached: false };
}
