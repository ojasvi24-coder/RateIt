import { generateText, Output } from "ai";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { getProduct, reviewsForProduct } from "@/lib/matching";
import { disallowedReviewIds } from "@/lib/assistant/context";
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
  generatedAt: string;
  cached: boolean;
}

type SummaryPayload = Omit<ProductSummaryResult, "generatedAt" | "cached">;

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
): Promise<SummaryPayload | null> {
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

/**
 * Grounded AI summary for one product, cached in ProductAiSummary and regenerated when the
 * review count changed or the prompt version did, so a page view does not always cost a live
 * API call. Returns null when GROQ_API_KEY is unset, the product has no reviews, or the call
 * fails, so callers render nothing rather than an error. The rest of the product page does not
 * depend on it.
 */
export async function generateProductSummary(productId: string): Promise<ProductSummaryResult | null> {
  if (!process.env.GROQ_API_KEY) return null;

  const product = await getProduct(productId);
  if (!product) return null;
  const blocked = await disallowedReviewIds(productId);
  const reviews = (await reviewsForProduct(productId)).filter((r) => !blocked.has(r.id));
  if (reviews.length === 0) return null;

  const version = resolvePromptVersion("productSummary");
  const dbProduct = await prisma.product.findUnique({ where: { slug: productId }, include: { aiSummary: true } });
  if (dbProduct?.aiSummary && dbProduct.aiSummary.reviewCountAtGen === reviews.length) {
    const parsed = parseCachedPayload(dbProduct.aiSummary.payload);
    if (parsed && parsed.promptVersion === version) {
      return { ...parsed, generatedAt: dbProduct.aiSummary.generatedAt.toISOString(), cached: true };
    }
  }

  const result = await runProductSummary(product, reviews, version);
  if (!result) return null;

  const now = new Date();
  await prisma.productAiSummary.upsert({
    where: { productId: dbProduct!.id },
    update: { model: PRIMARY_MODEL, payload: JSON.stringify(result), reviewCountAtGen: reviews.length, generatedAt: now },
    create: {
      productId: dbProduct!.id,
      model: PRIMARY_MODEL,
      payload: JSON.stringify(result),
      reviewCountAtGen: reviews.length,
      generatedAt: now,
    },
  });

  return { ...result, generatedAt: now.toISOString(), cached: false };
}
