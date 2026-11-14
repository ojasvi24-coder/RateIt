import { looksLikeAddOn, nameHead } from "@/lib/catalog/accessoryRules";
import { mentionCount, type RankableProduct } from "@/lib/ranking/evidence";

/**
 * Chooses which products the general assistant is shown for a free-text question. The old
 * choice matched the question's words against product names and summaries only, so "a game
 * controller that holds up to heavy use" matched on words like "use" and never checked whether
 * any reviewer had written about durability. This version works from the category index already
 * held in memory (no database read when warm):
 *   1. product-type words (controller, headphones, laptop) must appear in the product's name;
 *   2. topic words in the question (durable, battery, comfortable) are mapped to review topics;
 *   3. products are ranked by how many reviews actually mention those topics.
 * Accessories (cases, cables, chargers) are left out unless the question asks for one. Pure.
 */

/** Words that say nothing about which product is meant. */
const GENERIC = new Set([
  "the", "and", "for", "with", "that", "this", "have", "need", "want", "looking", "something", "someone", "thing", "things",
  "good", "best", "great", "nice", "which", "what", "who", "are", "was", "were", "from", "your", "you", "about", "into", "than",
  "then", "them", "they", "its", "can", "could", "would", "should", "will", "just", "like", "really", "very", "also", "any",
  "some", "more", "most", "pair", "set", "one", "use", "uses", "used", "using", "holds", "hold", "heavy", "long", "lasts", "last",
  "lasting", "strong", "life", "full", "day", "days", "school", "everyday", "daily", "flight", "flights", "travel", "older",
  "parent", "parents", "student", "kids", "kid", "reliable", "comfortable", "durable", "sturdy", "cheap", "affordable", "budget",
  "quality", "worth", "right", "all", "up", "down", "over", "under", "much", "many", "make", "makes", "does", "doesn",
]);

/** Question words that point to a review topic (an attribute key shared across categories). */
const TOPIC_HINTS: Record<string, RegExp> = {
  durability: /\b(holds? up|held up|heavy use|durab\w*|sturdy|rugged|tough|reliab\w*|built to last|long[- ]lasting|break|broke|breaks)\b/i,
  battery: /\b(battery|batteries|charge|charging|all[- ]day|full (school |work )?day|runtime|lasts?)\b/i,
  comfort: /\b(comfort\w*|cozy|soft|ear fatigue|long (flights?|hours|wear)|all[- ]day wear)\b/i,
  price: /\b(budget|cheap|afford\w*|value|price|worth|inexpensive)\b/i,
  noise_cancelling: /\b(noise|quiet|silent|cancel\w*)\b/i,
  performance: /\b(fast|speed|performance|lag|powerful|smooth)\b/i,
  sound: /\b(sound|audio|bass|loud|clear)\b/i,
  display: /\b(display|screen|bright|resolution)\b/i,
  fit: /\b(fit|fits|sizing|wide feet|narrow|true to size)\b/i,
};

export interface RetrievalProduct extends Pick<RankableProduct, "slug" | "category" | "evidence" | "qualifyingReviewCount"> {
  name: string;
}

export interface RetrievalPick {
  slug: string;
  category: string;
  score: number;
  topicMentions: number;
}

export function productTypeWords(query: string): string[] {
  return [
    ...new Set(
      query
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length >= 3 && !GENERIC.has(w) && !Object.values(TOPIC_HINTS).some((re) => re.test(w))),
    ),
  ];
}

export function topicsForQuery(query: string): string[] {
  return Object.entries(TOPIC_HINTS)
    .filter(([, re]) => re.test(query))
    .map(([topic]) => topic);
}

/** Tolerates a plural in the question ("headphones") against a singular name, and the reverse. */
function nameHas(name: string, word: string): boolean {
  // Only the part of the name that says what the product is, so "Mouse for Laptop" is not a laptop.
  const n = nameHead(name).toLowerCase();
  return n.includes(word) || (word.endsWith("s") && n.includes(word.slice(0, -1)));
}

const ACCESSORY_REQUEST = /\b(case|cover|cable|charger|adapter|cord|stand|skin)\b/i;
export const MIN_PICKS = 3;

/**
 * The best products for the question, or an empty list when the question names no product type
 * or too few products match (the caller then falls back to its older, broader selection).
 */
export function pickProductsByEvidence(query: string, products: RetrievalProduct[], limit = 8): RetrievalPick[] {
  const words = productTypeWords(query);
  if (words.length === 0) return [];
  const topics = topicsForQuery(query);
  const wantsAccessory = ACCESSORY_REQUEST.test(query);

  const scored: RetrievalPick[] = [];
  for (const p of products) {
    if (!wantsAccessory && looksLikeAddOn(p.name)) continue;
    const hits = words.filter((w) => nameHas(p.name, w)).length;
    if (hits === 0) continue;
    const topicMentions = topics.reduce((sum, t) => sum + Math.min(mentionCount(p.evidence[t]), 10), 0);
    scored.push({
      slug: p.slug,
      category: p.category,
      topicMentions,
      score: hits * 10 + topicMentions + Math.min(2, Math.log10(1 + p.qualifyingReviewCount)),
    });
  }
  scored.sort((a, b) => b.score - a.score || a.slug.localeCompare(b.slug));
  // With topics in the question, prefer products that have review evidence on them.
  const withEvidence = topics.length > 0 ? scored.filter((s) => s.topicMentions >= 3) : scored;
  const chosen = (withEvidence.length >= MIN_PICKS ? withEvidence : scored).slice(0, limit);
  return chosen.length >= MIN_PICKS ? chosen : [];
}
