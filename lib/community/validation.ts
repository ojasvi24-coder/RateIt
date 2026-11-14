import { isSubstantiveReview, whyInsubstantial } from "@/lib/catalog/reviewSubstance";

/**
 * Validation for a community review, shared by the server (which is the one that matters) and
 * the form (which uses it to give feedback before submitting). Pure, so it is tested without a
 * database.
 */

export const COMMUNITY_SOURCE_PROVIDER = "rateit_community";
export const COMMUNITY_SOURCE_NAME = "Rate It community review";
export const MIN_REVIEW_CHARS = 20;
export const MAX_REVIEW_CHARS = 2000;

export type ValidationResult =
  | { ok: true; rating: number; text: string; countsTowardComparisons: boolean }
  | { ok: false; error: string; field: "rating" | "text" };

/** Plain text only: normalizes line endings, drops control characters, caps blank lines. */
export function cleanReviewText(raw: string): string {
  return raw
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function validateCommunityReview(input: unknown): ValidationResult {
  const { rating, text } = (input ?? {}) as { rating?: unknown; text?: unknown };

  if (typeof rating !== "number" || !Number.isInteger(rating) || rating < 1 || rating > 5) {
    return { ok: false, field: "rating", error: "Choose a star rating from 1 to 5." };
  }
  if (typeof text !== "string") {
    return { ok: false, field: "text", error: "Write a few sentences about your experience." };
  }
  const cleaned = cleanReviewText(text);
  if (cleaned.length < MIN_REVIEW_CHARS) {
    return { ok: false, field: "text", error: `Write at least ${MIN_REVIEW_CHARS} characters so others can learn from it.` };
  }
  if (cleaned.length > MAX_REVIEW_CHARS) {
    return { ok: false, field: "text", error: `Keep it under ${MAX_REVIEW_CHARS} characters.` };
  }
  if (whyInsubstantial(cleaned) === "spam") {
    return { ok: false, field: "text", error: "That looks like promotion or contact details. Please describe your own experience with the product." };
  }
  // Accepted either way. Whether it also counts toward comparisons is the same substance check
  // imported reviews pass, so a short "great, love it" is published but does not help a product
  // become eligible.
  return { ok: true, rating, text: cleaned, countsTowardComparisons: isSubstantiveReview(cleaned) };
}

const CUES: Record<string, string> = {
  electronics: "How long did the battery or charge last, how did it perform, and what did you use it for?",
  headphones: "How do they sound and feel after a long session, and how is the noise blocking or battery?",
  running_shoes: "How many miles have you run in them, and how do they fit and hold up?",
  home_kitchen: "How did it work in everyday use, how easy is it to clean, and has it held up?",
  beauty_personal_care: "How long have you used it, what did it do for your skin or hair, and any scent or irritation?",
  clothing_accessories: "How does the fit and material feel, and how has it held up after washing or wear?",
  sports_fitness_outdoor: "How did it perform in real use, and how has it held up?",
  gaming_toys_hobbies: "How fun was it, for how long, and who was it for?",
  tools_automotive_pet: "How did it work on a real job, and has it held up?",
};
const GENERIC_CUE = "What did you use it for, how long have you had it, and what stood out, good or bad?";

/** An optional prompt shown next to the text box to encourage firsthand, concrete detail. */
export function communityCue(category: string): string {
  return CUES[category] ?? GENERIC_CUE;
}
