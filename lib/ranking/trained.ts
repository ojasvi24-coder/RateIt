import weightsFile from "@/lib/ranking/rankerWeightsV2.json";
import evalFile from "@/data/eval/priority-ranker-eval.json";
import {
  FEATURE_NAMES,
  applyFilters,
  baselineScore,
  categoryContext,
  labelFor,
  mentionCount,
  positionWeight,
  scenarioFeatures,
  type FeatureName,
  type RankScenario,
  type RankableProduct,
  type ShopperFilters,
} from "@/lib/ranking/evidence";

/**
 * The trained priority-matching ranker, run in-process on features that are already loaded
 * (lib/ranking/evidence.ts). The weights are a small file shipped with the app; scoring is a
 * dot product, so a ranking costs no database query and no model call.
 *
 * Which ranker is active is decided by the recorded held-out evaluation, not by a switch: the
 * trained ranker is used only when data/eval/priority-ranker-eval.json says it beat the weighted
 * baseline by the stated margin on held-out product families. RANKER=baseline forces the
 * fallback. The baseline (the existing rule-based score) stays in the code as that fallback.
 */

export interface TrainedWeights {
  version: string;
  featureNames: string[];
  weights: Record<string, number>;
}
export interface RankerEval {
  active: boolean;
  activationMargin: number;
  [key: string]: unknown;
}

const weights = weightsFile as TrainedWeights;
export const rankerEval = evalFile as unknown as RankerEval;

export type RankerName = "trained" | "baseline";

export function activeRanker(): RankerName {
  if (process.env.RANKER === "baseline") return "baseline";
  return rankerEval.active === true && hasValidWeights() ? "trained" : "baseline";
}

function hasValidWeights(): boolean {
  return FEATURE_NAMES.every((name) => typeof weights.weights[name] === "number" && Number.isFinite(weights.weights[name]));
}

export function trainedWeights(): Record<FeatureName, number> {
  return weights.weights as Record<FeatureName, number>;
}

export interface Explanation {
  /** Short, plain sentence built only from evidence that fed this product's score. */
  text: string;
  /** "strength" raised the score, "tradeoff" lowered it. */
  kind: "strength" | "tradeoff";
  attribute: string;
}

export interface RankedProduct {
  slug: string;
  score: number;
  ranker: RankerName;
  explanations: Explanation[];
}

export interface RankRequest {
  filters: ShopperFilters;
  scenario: RankScenario;
  /** Display names for attributes, for explanation text (attribute -> label). */
  labels: Record<string, string>;
  ranker?: RankerName;
}

/**
 * Filters first, then ranks what is left. A product the filters excluded is never returned and
 * can never be reordered back in: ranking only sees the filtered list.
 */
export function rankProducts(products: RankableProduct[], request: RankRequest): RankedProduct[] {
  const eligible = applyFilters(products, request.filters);
  const ranker = request.ranker ?? activeRanker();
  const ctx = categoryContext(eligible);
  const w = trainedWeights();

  const scored = eligible.map((product) => {
    const features = scenarioFeatures(product, request.scenario, ctx);
    const score =
      ranker === "trained" ? FEATURE_NAMES.reduce((sum, name) => sum + w[name] * features[name], 0) : baselineScore(product, request.scenario);
    return { product, score };
  });
  scored.sort((a, b) => b.score - a.score || a.product.slug.localeCompare(b.product.slug));

  return scored.map(({ product, score }) => ({
    slug: product.slug,
    score,
    ranker,
    explanations: explain(product, request, ranker),
  }));
}

/**
 * Explanations from the evidence that contributed. For each of the shopper's priorities the
 * product's own counts are turned into a sentence, and the priorities are ordered by how much
 * they moved this product's score under the ranker that is active (the trained weights, or the
 * baseline's weighted net). The two strongest positive contributions are shown as strengths and
 * the single largest negative one as the trade-off, only when the product has such evidence.
 */
export function explain(product: RankableProduct, request: RankRequest, ranker: RankerName): Explanation[] {
  const w = trainedWeights();
  const attributes = [...new Set(request.scenario.attributes)];
  const rows = attributes.map((attribute, index) => {
    const e = product.evidence[attribute];
    const n = mentionCount(e);
    const posN = e?.positive?.n ?? 0;
    const negN = e?.negative?.n ?? 0;
    const alpha = positionWeight(index);
    const contribution =
      ranker === "trained"
        ? alpha * (w.positiveRate * (posN / (n + 2)) + w.negativeRate * (negN / (n + 2)) + w.evidenceCoverage * (Math.min(n, 10) / 10))
        : (e?.positive?.w ?? 0) * (labelFor(e) === "mixed" ? 0.5 : labelFor(e) === "good_fit" ? 1 : 0) -
          (e?.negative?.w ?? 0) * (labelFor(e) === "mixed" ? 0.5 : labelFor(e) === "trade_off" ? 1 : 0);
    return { attribute, n, posN, negN, contribution };
  });

  const label = (a: string) => (request.labels[a] ?? a).toLowerCase();
  const reviews = product.qualifyingReviewCount;
  const out: Explanation[] = [];

  const strengths = rows.filter((r) => r.posN >= 2 && r.posN >= r.negN).sort((a, b) => b.contribution - a.contribution).slice(0, 2);
  for (const r of strengths) {
    out.push({
      kind: "strength",
      attribute: r.attribute,
      text: `${r.posN} of ${reviews} detailed reviews praise ${label(r.attribute)}${r.negN > 0 ? `; ${r.negN} criticize it` : ""}.`,
    });
  }
  const worst = rows.filter((r) => r.negN >= 1).sort((a, b) => b.negN / (b.n + 2) - a.negN / (a.n + 2) || a.contribution - b.contribution)[0];
  if (worst && !out.some((o) => o.attribute === worst.attribute && o.text.includes("criticize"))) {
    out.push({
      kind: "tradeoff",
      attribute: worst.attribute,
      text: `${worst.negN} of ${reviews} detailed reviews criticize ${label(worst.attribute)}.`,
    });
  }
  if (out.length === 0) {
    const covered = rows.filter((r) => r.n > 0).length;
    out.push({
      kind: "tradeoff",
      attribute: attributes[0],
      text:
        covered === 0
          ? `No detailed review mentions ${attributes.map(label).join(" or ")}, so this ranks on its overall rating and review count.`
          : `Only a few reviews mention ${attributes.map(label).join(" or ")}.`,
    });
  }
  return out;
}
