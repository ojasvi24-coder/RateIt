import { z } from "zod";

/** One line of the 3-line answer: a short, grounded claim about one real product.
 * supportingReviewIds has no .min(1): the route drops a line left with zero valid review
 * ids after filtering (see safeLine below), so an honest empty array here is safe, not a
 * missing one (the model can legitimately have less confidence in one line than another). */
export const LineSchema = z.object({
  productId: z.string().describe("Must be an id exactly as given in the PRODUCTS list."),
  line: z
    .string()
    .describe(
      "One short sentence, under 30 words. Attribute subjective claims to reviewers " +
        '("Reviewers say...", "One reviewer found..."), never state them as fact.',
    ),
  supportingReviewIds: z.array(z.string()).describe("Review ids from the REVIEWS list backing this line. Never invent an id."),
});

export const AssistantResponseSchema = z.object({
  bestMatch: LineSchema.nullable().describe(
    "The single best match for the shopper's need, and why. Null only if nothing in the data fits confidently.",
  ),
  mostImportantTradeoff: LineSchema.nullable().describe(
    "The single most important trade-off for the best match (or for the shopper's need generally). Null if no real trade-off is evidenced.",
  ),
  alternative: LineSchema.nullable().describe(
    "A different product, only when it offers a real, meaningful benefit the best match does not. Null when there is no such alternative; never filled in just to have three lines.",
  ),
  evidenceLimited: z
    .boolean()
    .describe("True if the available reviews are too thin to answer with real confidence."),
});

