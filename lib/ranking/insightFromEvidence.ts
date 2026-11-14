import { baselineScore, labelFor, mentionCount, type RankableProduct } from "@/lib/ranking/evidence";
import type { AttributeFit, FitLabel, Insight, PriorityKey } from "@/lib/types";

/**
 * Builds the same Insight object the product cards already render, from evidence aggregates
 * instead of loaded reviews. The labels use the same rule as lib/matching/index.ts (at least 3
 * mentions, then positive-only is a good fit, negative-only a trade-off, both is mixed). Because
 * no review rows are loaded, supportingReviewIds is empty and evidenceCount carries how many
 * reviews the label rests on; the product page lists the actual reviews.
 */

export interface PriorityRef {
  key: PriorityKey;
  attribute: string;
  label: string;
}

function summaryFor(label: FitLabel, priorityLabel: string): string {
  const p = priorityLabel.toLowerCase();
  switch (label) {
    case "good_fit":
      return `Good fit: reviewers consistently report this works well for ${p}.`;
    case "trade_off":
      return `Trade-off: reviewers consistently report issues with ${p}.`;
    case "mixed":
      return `Mixed: reviewers disagree on ${p}, depending on their use case.`;
    case "not_enough_reviews":
      return `Not enough reviews on ${p} yet.`;
  }
}

export function insightFromEvidence(product: RankableProduct, priorities: PriorityRef[], score?: number): Insight {
  const goodFit: AttributeFit[] = [];
  const tradeOffs: AttributeFit[] = [];
  const notStated: Insight["notStated"] = [];
  const seen = new Set<string>();

  for (const priority of priorities) {
    if (seen.has(priority.attribute)) continue;
    seen.add(priority.attribute);
    const evidence = product.evidence[priority.attribute];
    const label = labelFor(evidence);
    const fit: AttributeFit & { evidenceCount: number } = {
      attribute: priority.attribute,
      priorityKey: priority.key,
      label,
      summary: summaryFor(label, priority.label),
      supportingReviewIds: [],
      evidenceCount: mentionCount(evidence),
    };
    if (label === "good_fit") goodFit.push(fit);
    else if (label === "trade_off" || label === "mixed") tradeOffs.push(fit);
    else notStated.push({ attribute: priority.attribute, reason: `Fewer than 3 reviews mention ${priority.label.toLowerCase()} for this product.` });
  }

  let overallFitLabel: FitLabel = "mixed";
  if (goodFit.length > 0 && tradeOffs.length === 0) overallFitLabel = "good_fit";
  else if (tradeOffs.length > 0 && goodFit.length === 0) overallFitLabel = "trade_off";
  else if (goodFit.length === 0 && tradeOffs.length === 0) overallFitLabel = "not_enough_reviews";

  const scenario = { attributes: priorities.map((p) => p.attribute) };
  return {
    productId: product.slug,
    priorities: priorities.map((p) => p.key),
    overallFitLabel,
    overallSummary:
      overallFitLabel === "not_enough_reviews"
        ? "Not enough reviews on your chosen priorities yet."
        : `${goodFit.length} good fit${goodFit.length === 1 ? "" : "s"}, ${tradeOffs.length} trade-off${tradeOffs.length === 1 ? "" : "s"} for your priorities.`,
    goodFit,
    tradeOffs,
    conflicts: [],
    notStated,
    matchReasons: [],
    score: score ?? baselineScore(product, scenario),
  };
}
