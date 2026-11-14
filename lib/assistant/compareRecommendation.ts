import { generateText, Output } from "ai";
import { z } from "zod";
import { computeInsight, getProduct, reviewsForProduct } from "@/lib/matching";
import { getCategoryConfig } from "@/lib/matching/categories";
import { disallowedReviewIds } from "@/lib/assistant/context";
import {
  checkComparisonAvailability,
  selectComparisonExcerpts,
  truncateExcerpt,
  type ComparisonAvailability,
} from "@/lib/catalog/comparison";
import { isSubstantiveReview } from "@/lib/catalog/reviewSubstance";
import { formatPrice, priceDisplayLabel } from "@/lib/formatPrice";
import { COMPARISON_PROMPTS, resolvePromptVersion, type PromptVersion } from "@/lib/assistant/prompts";
import { generateWithFallback, isRateLimitError } from "@/lib/assistant/llm";
import type { PriorityKey, Product, Review } from "@/lib/types";


const LineSchema = z.object({
  productId: z.string().describe("Must be an id exactly as given in the product list below."),
  line: z
    .string()
    .describe(
      "One short sentence, under 30 words. Attribute subjective claims to reviewers " +
        '("Reviewers say...", "One reviewer found..."), never state them as fact.',
    ),
  supportingReviewIds: z.array(z.string()).describe("Review ids from the data below backing this line. Never invent an id."),
});

const CompareSchemaV1 = z.object({
  bestMatch: LineSchema.nullable().describe(
    "The single best match among the products given, and why. Null only if none fits confidently.",
  ),
  mostImportantTradeoff: LineSchema.nullable().describe(
    "The single most important trade-off for the best match, or for the shopper's priorities generally. Null if no real trade-off is evidenced.",
  ),
  alternative: LineSchema.nullable().describe(
    "A different product among those given, only when it offers a real, meaningful benefit the best match does not. Null when there is no such alternative.",
  ),
  evidenceLimited: z.boolean().describe("True if the reviews given are too thin to recommend confidently."),
});

export const CompareSchemaV2 = z.object({
  bestMatch: LineSchema.nullable().describe(
    "Which product fits the shopper's priorities better and the strongest reason why. Null only if the data is too thin to pick.",
  ),
  alternative: LineSchema.nullable().describe(
    "The strongest real reason to choose a DIFFERENT product than the one in bestMatch. Null if there is none.",
  ),
  whenItDepends: z
    .string()
    .nullable()
    .describe("Only when evidence is mixed: one sentence on what would make each product the better choice. Otherwise null."),
  evidenceGaps: z
    .array(z.string())
    .max(2)
    .describe("Up to two notes naming a specific product and priority that no excerpt covers. Empty if none."),
  evidenceLimited: z.boolean().describe("True if the data is too thin to pick confidently."),
});

export interface CompareLine {
  product: Product;
  line: string;
  supportingReviews: Review[];
}

export interface CompareRecommendationResult {
  bestMatch: CompareLine | null;
  mostImportantTradeoff: CompareLine | null;
  alternative: CompareLine | null;
  whenItDepends: string | null;
  evidenceGaps: string[];
  evidenceLimited: boolean;
}

export type CompareFailure =
  | { code: "not_configured" }
  | { code: "too_few_products" }
  | { code: "mixed_categories" }
  | { code: "unavailable"; items: ComparisonAvailability[] }
  | { code: "llm_failed"; busy: boolean };

export type CompareOutcome =
  | { ok: true; result: CompareRecommendationResult }
  | { ok: false; failure: CompareFailure };

export interface ComparisonEvidence {
  products: Product[];
  /** The exact text sent to the model as the user message. */
  userMessage: string;
  /** Every review id the model was shown, per product id. */
  shownReviewIds: Map<string, string[]>;
  /** Everything the model was shown, as one string, for groundedness checks. */
  evidenceText: string;
}

function starText(review: Review): string {
  if (review.rating == null || !review.ratingScale) return "unrated";
  const stars = Math.round((review.rating / review.ratingScale) * 5);
  return `${stars} of 5 stars`;
}

function catalogFacts(product: Product): string {
  const price = formatPrice(product);
  const label = priceDisplayLabel(product);
  const specs = product.specs
    ? Object.entries(product.specs)
        .slice(0, 8)
        .map(([k, v]) => `${k}: ${v}`)
        .join("; ")
    : "none on file";
  return `Name: ${product.name} | Brand: ${product.brand} | Price: ${price}${label ? ` (${label})` : ""} | Specs: ${specs}`;
}

/**
 * Builds what the model sees: per product, catalog facts (price, specs from catalog
 * fields), how many reviews mention each priority, and a small set of the strongest
 * excerpts. Assumes every product already passed checkComparisonAvailability.
 */
export async function buildComparisonEvidence(
  productIds: string[],
  priorities: PriorityKey[],
): Promise<ComparisonEvidence> {
  const products = (await Promise.all(productIds.map((id) => getProduct(id)))).filter((p): p is Product => p !== null);
  const categoryConfig = getCategoryConfig(products[0].category);
  const priorityDefs = priorities
    .map((key) => categoryConfig.priorities.find((def) => def.key === key))
    .filter((def): def is NonNull<typeof def> => Boolean(def));
  const priorityAttributes = new Set(priorityDefs.map((def) => def.attribute));

  const shownReviewIds = new Map<string, string[]>();
  const sections: string[] = [];

  for (const product of products) {
    const [reviews, blocked, insight] = await Promise.all([
      reviewsForProduct(product.id),
      disallowedReviewIds(product.id),
      computeInsight({ productId: product.id, priorities }),
    ]);
    const allowed = reviews.filter((r) => !blocked.has(r.id));
    const substantive = allowed.filter((r) => isSubstantiveReview(r.text));

    const coverage = priorityDefs
      .map((def) => {
        const n = substantive.filter((r) => r.attributeMentions.some((m) => m.attribute === def.attribute)).length;
        return `${def.label}: ${n === 0 ? "no review mentions it" : `${n} of ${substantive.length} reviews mention it`}`;
      })
      .join("; ");

    const excerpts = selectComparisonExcerpts(
      allowed.map((r) => ({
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
      priorityAttributes,
    );
    shownReviewIds.set(product.id, excerpts.map((e) => e.id));

    const lines = excerpts
      .map((e) => {
        const r = allowed.find((x) => x.id === e.id) as Review;
        return `  [${e.id}] (${starText(r)}${r.verifiedPurchase ? ", verified purchase" : ""}) "${truncateExcerpt(e.text)}"`;
      })
      .join("\n");

    sections.push(
      `PRODUCT [${product.id}]\nCATALOG FACTS: ${catalogFacts(product)}\n` +
        `Detailed reviews on file: ${substantive.length}. Rule-based fit for the priorities: ${insight.overallSummary}\n` +
        `Priority coverage: ${coverage || "n/a"}\nREVIEW EXCERPTS:\n${lines}`,
    );
  }

  const userMessage = `Shopper priorities: ${priorityDefs.map((d) => d.label).join(", ")}\n\n${sections.join("\n\n")}`;
  return { products, userMessage, shownReviewIds, evidenceText: userMessage };
}

type NonNull<T> = T extends null | undefined ? never : T;

export interface GenerateCompareOptions {
  promptVersion?: PromptVersion;
}

/**
 * Grounded AI recommendation for a specific set of products the shopper is comparing, run
 * only when they click the button. Every product is checked against the shared comparison
 * availability rule first, so the same eligibility that lists a product also lets it be
 * compared. A failed model call is reported as a distinct outcome: the side-by-side table
 * never depends on this function.
 */
export async function generateCompareRecommendation(
  productIds: string[],
  priorities: PriorityKey[],
  options: GenerateCompareOptions = {},
): Promise<CompareOutcome> {
  if (!process.env.GROQ_API_KEY) return { ok: false, failure: { code: "not_configured" } };
  if (productIds.length < 2) return { ok: false, failure: { code: "too_few_products" } };

  const availability = await checkComparisonAvailability(productIds);
  const blocked = availability.filter((a) => !a.comparable);
  if (blocked.length > 0) return { ok: false, failure: { code: "unavailable", items: blocked } };
  if (new Set(availability.map((a) => a.category)).size > 1) return { ok: false, failure: { code: "mixed_categories" } };

  const version = resolvePromptVersion("comparison", options.promptVersion);
  const evidence = await buildComparisonEvidence(productIds, priorities);
  const validProductIds = new Set(productIds);
  const validReviewIds = new Set([...evidence.shownReviewIds.values()].flat());

  type Line = z.infer<typeof LineSchema>;
  let bestMatchLine: Line | null;
  let tradeoffLine: Line | null = null;
  let alternativeLine: Line | null;
  let whenItDepends: string | null = null;
  let evidenceGaps: string[] = [];
  let evidenceLimited: boolean;

  try {
    const common = {
      // 900 was confirmed live to be enough for the 3-line shape; kept for both versions.
      maxOutputTokens: 900,
      providerOptions: { groq: { reasoningEffort: "low" as const } },
      system: COMPARISON_PROMPTS[version],
      prompt: evidence.userMessage,
    };
    if (version === "v1") {
      const { value: result } = await generateWithFallback((model) =>
        generateText({ ...common, model, output: Output.object({ schema: CompareSchemaV1 }) }),
      );
      const parsed = result.output;
      if (!parsed) return { ok: false, failure: { code: "llm_failed", busy: false } };
      bestMatchLine = parsed.bestMatch;
      tradeoffLine = parsed.mostImportantTradeoff;
      alternativeLine = parsed.alternative;
      evidenceLimited = parsed.evidenceLimited;
    } else {
      const { value: result } = await generateWithFallback((model) =>
        generateText({ ...common, model, output: Output.object({ schema: CompareSchemaV2 }) }),
      );
      const parsed = result.output;
      if (!parsed) return { ok: false, failure: { code: "llm_failed", busy: false } };
      bestMatchLine = parsed.bestMatch;
      alternativeLine = parsed.alternative;
      whenItDepends = parsed.whenItDepends;
      evidenceGaps = parsed.evidenceGaps;
      evidenceLimited = parsed.evidenceLimited;
    }
  } catch (error) {
    console.error("compare recommendation failed", error);
    // Both the primary and the fallback model were rate limited (see lib/assistant/llm.ts).
    const busy = isRateLimitError(error);
    return { ok: false, failure: { code: "llm_failed", busy } };
  }

  const reviewCache = new Map<string, Review[]>();
  async function reviewsOf(id: string): Promise<Review[]> {
    if (!reviewCache.has(id)) reviewCache.set(id, await reviewsForProduct(id));
    return reviewCache.get(id) as Review[];
  }

  /** Smaller models sometimes wrap an id in brackets or cut a long slug short. Accept an exact
   * id, or one that matches exactly one product after trimming, never a guess between several. */
  function canonicalProductId(raw: string): string | null {
    const cleaned = raw.replace(/[\[\]\s]/g, "").toLowerCase();
    if (!cleaned) return null;
    const exact = productIds.filter((id) => id.toLowerCase() === cleaned);
    if (exact.length === 1) return exact[0];
    const near = productIds.filter((id) => id.toLowerCase().startsWith(cleaned) || cleaned.startsWith(id.toLowerCase()));
    return near.length === 1 ? near[0] : null;
  }

  async function resolveLine(rawLine: Line | null): Promise<CompareLine | null> {
    if (!rawLine) return null;
    const productId = canonicalProductId(rawLine.productId);
    if (!productId || !validProductIds.has(productId)) return null;
    const line = { ...rawLine, productId, supportingReviewIds: rawLine.supportingReviewIds.map((id) => id.replace(/[\[\]\s]/g, "")) };
    const product = evidence.products.find((p) => p.id === line.productId);
    if (!product) return null;
    let ids = line.supportingReviewIds.filter((id) => validReviewIds.has(id) && (evidence.shownReviewIds.get(line.productId) ?? []).includes(id));
    // The model saw only these excerpts for this product, so when it cites none validly the
    // line still rests on them: show the first two as the evidence considered rather than
    // dropping a correct answer.
    if (ids.length === 0) ids = (evidence.shownReviewIds.get(line.productId) ?? []).slice(0, 2);
    if (ids.length === 0) return null;
    const all = await reviewsOf(line.productId);
    const supportingReviews = all.filter((r) => ids.includes(r.id));
    if (supportingReviews.length === 0) return null;
    return { product, line: line.line, supportingReviews };
  }

  const [bestMatch, mostImportantTradeoff, alternativeRaw] = await Promise.all([
    resolveLine(bestMatchLine),
    resolveLine(tradeoffLine),
    resolveLine(alternativeLine),
  ]);
  // The "other choice" must be a different product from the pick.
  const alternative = alternativeRaw && bestMatch && alternativeRaw.product.id === bestMatch.product.id ? null : alternativeRaw;

  return {
    ok: true,
    result: {
      bestMatch,
      mostImportantTradeoff,
      alternative,
      whenItDepends: whenItDepends?.trim() ? whenItDepends : null,
      evidenceGaps: evidenceGaps.filter((g) => g.trim().length > 0),
      evidenceLimited: evidenceLimited || bestMatch === null,
    },
  };
}
