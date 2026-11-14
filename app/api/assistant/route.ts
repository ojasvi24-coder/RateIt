import { NextResponse } from "next/server";
import { APICallError, RetryError, generateText, NoObjectGeneratedError, Output } from "ai";
import { groq } from "@ai-sdk/groq";
import { buildGroundingContext, buildValidIdSets } from "@/lib/assistant/context";
import { getProduct, reviewsForProduct } from "@/lib/matching";
import { priorityMatchPrompt, resolvePromptVersion } from "@/lib/assistant/prompts";
import { AssistantResponseSchema, LineSchema } from "@/lib/assistant/priorityMatchSchema";
import type { z } from "zod";
import type { Product, Review } from "@/lib/types";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    return NextResponse.json(
      {
        error: "The AI assistant is not configured on this server. Set GROQ_API_KEY to enable it.",
      },
      { status: 503 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Request body must be JSON." }, { status: 400 });
  }

  const { query } = (body ?? {}) as { query?: unknown };
  if (typeof query !== "string" || query.trim().length === 0) {
    return NextResponse.json({ error: "query is required." }, { status: 400 });
  }
  if (query.length > 500) {
    return NextResponse.json({ error: "query must be 500 characters or fewer." }, { status: 400 });
  }

  const [groundingContext, validIds] = await Promise.all([buildGroundingContext(query), buildValidIdSets()]);

  let parsed: z.infer<typeof AssistantResponseSchema> | undefined;
  try {
    const result = await generateText({
      model: groq("openai/gpt-oss-120b"),
      maxOutputTokens: 900,
      providerOptions: { groq: { reasoningEffort: "low" } },
      system: priorityMatchPrompt(resolvePromptVersion("priorityMatch"), groundingContext),
      prompt: query,
      output: Output.object({ schema: AssistantResponseSchema }),
    });
    parsed = result.output;
  } catch (error) {
    if (NoObjectGeneratedError.isInstance(error)) {
      console.error("assistant produced an invalid response", error.text);
    } else {
      console.error("assistant request failed", error);
    }
    // Groq's free tier shares one rate limit across every call this app makes to it
    // (this endpoint, product-page summaries, compare recommendations); busy traffic can
    // exhaust it even when this one request is well within the usual grounding budget.
    // That is a distinct, honest "try again shortly" state, not a real failure.
    const cause = RetryError.isInstance(error) ? error.lastError : error;
    if (APICallError.isInstance(cause) && (cause.statusCode === 429 || cause.statusCode === 413)) {
      return NextResponse.json(
        { error: "The assistant is temporarily busy. Please try again in a moment." },
        { status: 429 },
      );
    }
    return NextResponse.json({ error: "The assistant could not complete that request." }, { status: 502 });
  }

  if (!parsed) {
    return NextResponse.json({ error: "The assistant response could not be parsed." }, { status: 502 });
  }

  interface ResolvedLine {
    product: Product;
    line: string;
    supportingReviews: Review[];
  }

  /**
   * Defensive grounding check, then a real server-side resolve: never forward a product
   * id or review id the model hallucinated, even though the system prompt and schema
   * already constrain it, and never forward anything but this app's own stored data. Null
   * in, or dropped for an invalid product / zero valid supporting reviews, becomes null
   * out, the same honest "nothing here" state as the model choosing null itself.
   */
  async function resolveLine(
    line: z.infer<typeof LineSchema> | null,
  ): Promise<ResolvedLine | null> {
    if (!line || !validIds.productSlugs.has(line.productId)) return null;
    const supportingReviewIds = line.supportingReviewIds.filter((id) => validIds.reviewIds.has(id));
    if (supportingReviewIds.length === 0) return null;
    const product = await getProduct(line.productId);
    if (!product) return null;
    const allReviews = await reviewsForProduct(line.productId);
    const supportingReviews = allReviews.filter((r) => supportingReviewIds.includes(r.id));
    if (supportingReviews.length === 0) return null;
    return { product, line: line.line, supportingReviews };
  }

  const [bestMatch, mostImportantTradeoff, alternative] = await Promise.all([
    resolveLine(parsed.bestMatch),
    resolveLine(parsed.mostImportantTradeoff),
    resolveLine(parsed.alternative),
  ]);

  return NextResponse.json({
    bestMatch,
    mostImportantTradeoff,
    alternative,
    evidenceLimited: parsed.evidenceLimited || bestMatch === null,
  });
}
