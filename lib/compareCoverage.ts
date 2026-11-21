import { MIN_MENTIONS_FOR_CONFIDENCE } from "@/lib/ranking/evidence";

/**
 * How well the reviews cover each priority, for the products being compared. "Not enough review
 * evidence" in a comparison almost always means one product has fewer than a few reviews that
 * mention a topic, not that nothing can be said, so the page shows the real counts and points to
 * the priorities these products do have evidence for. Pure and tested; the counts come from the
 * in-memory category index (see app/api/ask/topics).
 */

export interface CoverageRow {
  key: string;
  label: string;
  /** The review topic behind this priority. Two priorities can share one (Travel and Comfort). */
  attribute: string;
  /** Reviews that mention the topic, per product id. */
  perProduct: Record<string, number>;
}

/** For each priority the shopper picked, the products whose reviews are too thin to judge it. */
export function weakPriorities(coverage: CoverageRow[], priorities: string[], productIds: string[]): { key: string; label: string; weakProductIds: string[] }[] {
  const out: { key: string; label: string; weakProductIds: string[] }[] = [];
  for (const key of priorities) {
    const row = coverage.find((r) => r.key === key);
    if (!row) continue;
    const weak = productIds.filter((id) => (row.perProduct[id] ?? 0) < MIN_MENTIONS_FOR_CONFIDENCE);
    if (weak.length > 0) out.push({ key, label: row.label, weakProductIds: weak });
  }
  return out;
}

/**
 * Priorities every product has enough reviews for, best covered first, one per topic. The "best
 * covered" score is the fewest mentions across the products, because a comparison is only as
 * strong as its thinnest product.
 */
export function suggestedPriorities(coverage: CoverageRow[], productIds: string[], limit = 3): CoverageRow[] {
  const scored = coverage
    .map((row) => ({ row, min: Math.min(...productIds.map((id) => row.perProduct[id] ?? 0)) }))
    .filter((entry) => entry.min >= MIN_MENTIONS_FOR_CONFIDENCE)
    .sort((a, b) => b.min - a.min);
  const seen = new Set<string>();
  const picked: CoverageRow[] = [];
  for (const { row } of scored) {
    if (seen.has(row.attribute)) continue;
    seen.add(row.attribute);
    picked.push(row);
    if (picked.length >= limit) break;
  }
  return picked;
}

/** A topic needs at least this many reviews before a product is called "strong on" it. */
export const STRONG_TOPIC_MIN_MENTIONS = 5;

/**
 * The topics a product's reviews cover best, for the "strong on comfort, sound" line on a product
 * tile. Counts come from the category index. One topic per attribute (Travel and Comfort share
 * one), best covered first, and only topics with at least STRONG_TOPIC_MIN_MENTIONS reviews.
 */
export function strongTopics(
  mentionsByAttribute: Record<string, number>,
  priorities: { label: string; attribute: string }[],
  limit = 2,
): string[] {
  const seen = new Set<string>();
  return priorities
    .map((p) => ({ ...p, count: mentionsByAttribute[p.attribute] ?? 0 }))
    .filter((p) => p.count >= STRONG_TOPIC_MIN_MENTIONS)
    .sort((a, b) => b.count - a.count)
    .filter((p) => {
      if (seen.has(p.attribute)) return false;
      seen.add(p.attribute);
      return true;
    })
    .slice(0, limit)
    .map((p) => p.label);
}
