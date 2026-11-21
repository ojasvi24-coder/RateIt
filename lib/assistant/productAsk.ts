import "server-only";
import { generateText, Output } from "ai";
import { prisma } from "@/lib/db";
import { customerFacingWhere } from "@/lib/matching/eligibility";
import { getCategoryConfig, isKnownCategory } from "@/lib/matching/categories";
import { aiBlockedProviders } from "@/lib/catalog/aiPolicy";
import { answerCacheKey, readAnswer, writeAnswer } from "@/lib/cache/answerCache";
import { selectComparisonExcerpts, truncateExcerpt } from "@/lib/catalog/comparison";
import { isSubstantiveReview } from "@/lib/catalog/reviewSubstance";
import { formatPrice, priceDisplayLabel } from "@/lib/formatPrice";
import { generateWithFallback, isRateLimitError } from "@/lib/assistant/llm";
import {
  ASK_PROMPT_VERSION,
  AskSchema,
  MAX_QUESTION_CHARS,
  buildAskSystemPrompt,
  buildAskUserMessage,
  type AskAnswerShape,
  type AskProductEvidence,
  type QuestionKind,
} from "@/lib/assistant/askPrompts";

/**
 * Answers one shopper question about one or more specific products (Ask RateIt).
 *
 * Neon cost, by design:
 *  - a repeated question is a cache hit and costs ZERO database queries and no model call (the
 *    key holds the product ids, the normalized question, the priorities, the budget, the prompt
 *    version and each product's review-data version, so any community review write for a product
 *    makes only that product's answers miss);
 *  - a miss reads the selected products and a bounded set of their strongest reviews in a single
 *    batch (a few statements, however many products are selected), calls the model once, and
 *    stores the answer. Nothing runs unless a shopper asked.
 */

export interface AskRequest {
  slugs: string[];
  kind: QuestionKind;
  question: string;
  priorities: string[];
  budgetCents: number | null;
  /** The review-data versions the shopper's page was built from (lets a hit skip the database). */
  reviewVersions: Record<string, number>;
}

export interface AskSource {
  reviewId: string;
  productSlug: string;
  snippet: string;
}

export interface AskAnswer extends AskAnswerShape {
  products: { slug: string; name: string }[];
  sources: AskSource[];
  promptVersion: string;
  reviewVersions: Record<string, number>;
}

export type AskFailure =
  | { code: "not_configured" }
  | { code: "bad_request"; message: string }
  | { code: "unavailable"; slugs: string[] }
  | { code: "llm_failed"; busy: boolean };

export type AskOutcome = { ok: true; answer: AskAnswer; cached: boolean } | { ok: false; failure: AskFailure };

const REVIEW_FETCH_PER_PRODUCT = 30;
const EXCERPTS_PER_PRODUCT = 5;

/** Attributes a free-form question is about, found by the category's own priority words. */
export function attributesForQuestion(question: string, category: string): string[] {
  if (!isKnownCategory(category)) return [];
  const q = question.toLowerCase();
  return getCategoryConfig(category)
    .priorities.filter((def) => [def.label, def.key, ...(def.synonyms ?? [])].some((word) => q.includes(word.toLowerCase())))
    .map((def) => def.attribute);
}

export function validateAskRequest(input: unknown): { ok: true; value: AskRequest } | { ok: false; message: string } {
  const body = (input ?? {}) as Partial<Record<keyof AskRequest, unknown>>;
  const slugs = body.slugs;
  if (!Array.isArray(slugs) || slugs.length < 1 || slugs.length > 3 || !slugs.every((s) => typeof s === "string" && s.length > 0 && s.length < 300)) {
    return { ok: false, message: "slugs must list one to three product ids." };
  }
  if (typeof body.question !== "string" || body.question.trim().length < 3 || body.question.length > MAX_QUESTION_CHARS) {
    return { ok: false, message: `question must be 3 to ${MAX_QUESTION_CHARS} characters.` };
  }
  const kinds: QuestionKind[] = ["worth_it", "trade_off", "category", "which_fits"];
  if (!kinds.includes(body.kind as QuestionKind)) return { ok: false, message: "kind is not recognised." };
  if (body.kind === "which_fits" && slugs.length < 2) return { ok: false, message: "Choose at least two products to compare." };
  const priorities = body.priorities;
  if (!Array.isArray(priorities) || priorities.length > 5 || !priorities.every((p) => typeof p === "string")) {
    return { ok: false, message: "priorities must be up to five keys." };
  }
  const budget = body.budgetCents;
  if (budget != null && !(typeof budget === "number" && Number.isFinite(budget) && budget > 0)) {
    return { ok: false, message: "budgetCents must be a positive number." };
  }
  const versions = body.reviewVersions;
  const reviewVersions: Record<string, number> = {};
  if (versions && typeof versions === "object") {
    for (const [slug, v] of Object.entries(versions as Record<string, unknown>)) if (typeof v === "number" && Number.isInteger(v)) reviewVersions[slug] = v;
  }
  return {
    ok: true,
    value: {
      slugs: slugs as string[],
      kind: body.kind as QuestionKind,
      question: body.question.trim(),
      priorities: priorities as string[],
      budgetCents: (budget as number | null | undefined) ?? null,
      reviewVersions,
    },
  };
}

export async function answerProductQuestion(request: AskRequest): Promise<AskOutcome> {
  const keyParts = (versions: Record<string, number>) => ({
    slugs: request.slugs,
    question: request.question,
    priorities: request.priorities,
    budgetCents: request.budgetCents,
    promptVersion: ASK_PROMPT_VERSION,
    reviewVersions: versions,
  });

  // 1. The shopper's page already knows each product's review-data version; if the answer for
  //    exactly that state is cached, nothing else runs.
  const claimedKey = answerCacheKey(keyParts(request.reviewVersions));
  const claimed = await readAnswer<AskAnswer>(claimedKey);
  if (claimed) return { ok: true, answer: claimed, cached: true };

  if (!process.env.GROQ_API_KEY) return { ok: false, failure: { code: "not_configured" } };

  // 2. One batch read: the products (the visibility gate applies) and their strongest reviews.
  const products = await prisma.product.findMany({
    where: { slug: { in: request.slugs }, ...customerFacingWhere() },
    select: {
      id: true,
      slug: true,
      name: true,
      brand: true,
      category: true,
      priceAmountCents: true,
      priceCurrency: true,
      priceText: true,
      priceObservedAt: true,
      specsJson: true,
      reviewVersion: true,
      qualifyingReviewCount: true,
    },
  });
  const missing = request.slugs.filter((slug) => !products.some((p) => p.slug === slug));
  if (missing.length > 0) return { ok: false, failure: { code: "unavailable", slugs: missing } };
  if (new Set(products.map((p) => p.category)).size > 1) {
    return { ok: false, failure: { code: "bad_request", message: "Products must be from the same category." } };
  }

  const actualVersions = Object.fromEntries(products.map((p) => [p.slug, p.reviewVersion]));
  const actualKey = answerCacheKey(keyParts(actualVersions));
  if (actualKey !== claimedKey) {
    // The page was stale (a review changed since it loaded); another visitor may have the
    // current answer cached.
    const current = await readAnswer<AskAnswer>(actualKey);
    if (current) return { ok: true, answer: current, cached: true };
  }

  const blocked = await aiBlockedProviders();
  const reviewRows = await prisma.review.findMany({
    where: { productId: { in: products.map((p) => p.id) }, status: "published", ...(blocked.size > 0 ? { sourceProvider: { notIn: [...blocked] } } : {}) },
    orderBy: [{ qualityScore: { sort: "desc", nulls: "last" } }, { publishedAt: "desc" }],
    take: REVIEW_FETCH_PER_PRODUCT * products.length,
    select: {
      id: true,
      productId: true,
      text: true,
      rating: true,
      ratingScale: true,
      verifiedPurchase: true,
      helpfulVotes: true,
      qualityScore: true,
      sourceType: true,
      attributeMentions: { select: { attribute: true, polarity: true } },
    },
  });

  // 3. Evidence per product: catalog facts, how many reviews cover each priority, a few excerpts.
  const category = products[0].category;
  const config = isKnownCategory(category) ? getCategoryConfig(category) : null;
  const priorityDefs = (config ? request.priorities.map((key) => config.priorities.find((d) => d.key === key)) : []).filter(
    (d): d is NonNullable<typeof d> => Boolean(d),
  );
  const focus = new Set([...priorityDefs.map((d) => d.attribute), ...attributesForQuestion(request.question, category)]);

  const shown = new Map<string, { id: string; slug: string; text: string }>();
  const evidence: AskProductEvidence[] = products.map((p) => {
    const mine = reviewRows.filter((r) => r.productId === p.id);
    const substantive = mine.filter((r) => isSubstantiveReview(r.text));
    const excerpts = selectComparisonExcerpts(
      mine.map((r) => ({
        id: r.id,
        text: r.text,
        rating: r.rating ?? undefined,
        ratingScale: r.ratingScale ?? undefined,
        sourceType: r.sourceType,
        verifiedPurchase: r.verifiedPurchase,
        helpfulVotes: r.helpfulVotes,
        qualityScore: r.qualityScore,
        attributeMentions: r.attributeMentions,
      })),
      focus,
      EXCERPTS_PER_PRODUCT,
    );
    for (const e of excerpts) shown.set(e.id, { id: e.id, slug: p.slug, text: e.text });
    const coverage = priorityDefs
      .map((def) => {
        const n = substantive.filter((r) => r.attributeMentions.some((m) => m.attribute === def.attribute)).length;
        return `${def.label}: ${n === 0 ? "no review mentions it" : `${n} of ${substantive.length} reviews mention it`}`;
      })
      .join("; ");
    const label = priceDisplayLabel({ priceText: p.priceText, priceObservedAt: p.priceObservedAt?.toISOString() ?? null });
    return {
      slug: p.slug,
      name: p.name,
      brand: p.brand,
      priceText: `${formatPrice({ priceCurrency: p.priceCurrency, priceAmountCents: p.priceAmountCents, priceObservedAt: p.priceObservedAt })}${label ? ` (${label})` : ""}`,
      specs: p.specsJson ? (JSON.parse(p.specsJson) as Record<string, string>) : null,
      reviewCount: p.qualifyingReviewCount,
      coverage,
      excerpts: excerpts.map((e) => ({
        id: e.id,
        stars: e.rating != null && e.ratingScale ? `${Math.round((e.rating / e.ratingScale) * 5)} of 5 stars` : "unrated",
        verified: e.verifiedPurchase === true,
        text: truncateExcerpt(e.text),
      })),
    };
  });

  // 4. One model call.
  let parsed: AskAnswerShape | undefined;
  try {
    const { value } = await generateWithFallback((model) =>
      generateText({
        model,
        maxOutputTokens: 700,
        providerOptions: { groq: { reasoningEffort: "low" } },
        system: buildAskSystemPrompt(request.kind),
        prompt: buildAskUserMessage({
          question: request.question,
          budgetCents: request.budgetCents,
          priorityLabels: priorityDefs.map((d) => d.label),
          products: evidence,
        }),
        output: Output.object({ schema: AskSchema }),
      }),
    );
    parsed = value.output;
  } catch (error) {
    console.error("ask answer failed", error);
    return { ok: false, failure: { code: "llm_failed", busy: isRateLimitError(error) } };
  }
  if (!parsed) return { ok: false, failure: { code: "llm_failed", busy: false } };

  // 5. Keep only citations that were actually shown; if none were valid, the answer still rests
  //    on the excerpts the model saw, so show the first two instead of dropping a good answer.
  let cited = parsed.supportingReviewIds.map((id) => id.replace(/[[\]\s]/g, "")).filter((id) => shown.has(id));
  if (cited.length === 0) cited = [...shown.keys()].slice(0, 2);
  const favored = parsed.favoredProductId?.replace(/[[\]\s]/g, "") ?? null;

  const answer: AskAnswer = {
    ...parsed,
    favoredProductId: favored && request.slugs.includes(favored) ? favored : null,
    supportingReviewIds: cited,
    products: products.map((p) => ({ slug: p.slug, name: p.name })),
    sources: cited.map((id) => ({ reviewId: id, productSlug: shown.get(id)!.slug, snippet: truncateExcerpt(shown.get(id)!.text, 140) })),
    promptVersion: ASK_PROMPT_VERSION,
    reviewVersions: actualVersions,
  };
  // Stored under the key of the data the answer was actually built from, never under a version
  // the client merely claimed, so a client cannot park an answer under a future version.
  await writeAnswer(actualKey, answer, request.slugs);
  return { ok: true, answer, cached: false };
}
