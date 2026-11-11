import type { CategoryConfig, Polarity } from "@/lib/types";

export interface ExtractedMention {
  attribute: string;
  polarity: Polarity;
  note: string;
}

const NOTE_CONTEXT_CHARS = 50;

function buildNote(text: string, matchIndex: number, matchLength: number): string {
  const start = Math.max(0, matchIndex - NOTE_CONTEXT_CHARS);
  const end = Math.min(text.length, matchIndex + matchLength + NOTE_CONTEXT_CHARS);
  const prefix = start > 0 ? "..." : "";
  const suffix = end < text.length ? "..." : "";
  return `${prefix}${text.slice(start, end).trim()}${suffix}`;
}

/**
 * This project has no NLP sentiment step, so polarity is never independently assessed per
 * attribute. It is read directly from the review's own real star rating: high overall
 * rating -> "positive", low -> "negative", middle -> "mixed". A mention therefore honestly
 * means "this review mentions X and the reviewer rated the product high/low/middling
 * overall," not an independent claim about sentiment toward X specifically. A review with
 * no rating produces no mentions at all, since polarity cannot be derived without one.
 */
function polarityFromRating(rating: number | undefined, ratingScale: number | undefined): Polarity | null {
  if (rating == null || !ratingScale) return null;
  const normalized = rating / ratingScale;
  if (normalized >= 0.8) return "positive";
  if (normalized <= 0.4) return "negative";
  return "mixed";
}

/**
 * Keyword/synonym matching against a category's own vocabulary (each data/categories/*.json
 * priority's `synonyms` list), the mechanism those lists were defined for but that no
 * import path had ever actually run before this: every real imported review had zero
 * ReviewAttributeMention rows, so the rule-based matching engine behind /find had no
 * evidence at all for any of it and labeled every priority "not enough reviews" on every
 * real product. `note` is a real substring of the review's own text around the matched
 * word, never invented, so every mention still traces back to the source text per this
 * project's "cite it or say not stated" rule.
 */
export function extractAttributeMentions(
  text: string,
  rating: number | undefined,
  ratingScale: number | undefined,
  categoryConfig: CategoryConfig,
): ExtractedMention[] {
  const polarity = polarityFromRating(rating, ratingScale);
  if (!polarity) return [];

  const lowerText = text.toLowerCase();
  const mentions: ExtractedMention[] = [];
  const seenAttributes = new Set<string>();

  for (const priority of categoryConfig.priorities) {
    if (seenAttributes.has(priority.attribute)) continue;
    for (const synonym of priority.synonyms) {
      const index = lowerText.indexOf(synonym.toLowerCase());
      if (index !== -1) {
        seenAttributes.add(priority.attribute);
        mentions.push({
          attribute: priority.attribute,
          polarity,
          note: buildNote(text, index, synonym.length),
        });
        break;
      }
    }
  }

  return mentions;
}
