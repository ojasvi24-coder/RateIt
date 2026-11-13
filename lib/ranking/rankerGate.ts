import { readFileSync } from "node:fs";
import path from "node:path";
import { FEATURE_ORDER, type RankerFeatures } from "@/lib/ranking/features";

/**
 * Gates the learned ranker (scripts/ranker-train/train_ranker.py) behind two independent
 * checks, both required: the recorded held-out eval result says it beat the baseline by
 * the stated margin, AND an operator has explicitly set RANKER_ACTIVE=true. The eval
 * result alone is not treated as sufficient to change live ranking behavior: this
 * prototype's hand-labeled set is small (a few dozen pairs) and its labels were derived
 * from the same rating/review-quality signals the ranker's own features include, which is
 * a real methodological circularity, not a validated proof that the ranker generalizes.
 * See DECISIONS.md. Actually flipping RANKER_ACTIVE is a deliberate, informed operator
 * decision, not an automatic consequence of this round's numbers.
 */

export interface RankerEvalResult {
  seed: number;
  testFraction: number;
  activationMargin: number;
  totalPairs: number;
  tiePairs: number;
  trainPairs: number;
  testPairs: number;
  baselineAccuracy: number | null;
  learnedAccuracy: number | null;
  active: boolean;
}

export interface RankerWeights {
  featureOrder: string[];
  coefficients: Record<string, number>;
  intercept: number;
}

function readJsonFile<T>(relativePath: string): T | null {
  try {
    const fullPath = path.join(process.cwd(), relativePath);
    return JSON.parse(readFileSync(fullPath, "utf-8")) as T;
  } catch {
    return null;
  }
}

export function readRankerEvalResult(): RankerEvalResult | null {
  return readJsonFile<RankerEvalResult>("data/eval/ranker-eval-results.json");
}

function readRankerWeights(): RankerWeights | null {
  return readJsonFile<RankerWeights>("lib/ranking/rankerWeights.json");
}

/** True only when the recorded eval says the ranker beat baseline AND the operator has
 * explicitly opted in via RANKER_ACTIVE=true. Either condition missing means "no". */
export function isRankerActive(): boolean {
  if (process.env.RANKER_ACTIVE !== "true") return false;
  const evalResult = readRankerEvalResult();
  return evalResult?.active === true;
}

function sigmoid(x: number): number {
  return 1 / (1 + Math.exp(-x));
}

/**
 * Returns a [0, 1] learned preference score for one product's features, or null when the
 * ranker is not active (either gate failed, or the weights file is missing/invalid). Never
 * throws: a missing or malformed weights file degrades to "not active", the same as if
 * RANKER_ACTIVE were unset.
 */
export function scoreWithRanker(features: RankerFeatures): number | null {
  if (!isRankerActive()) return null;
  const weights = readRankerWeights();
  if (!weights) return null;

  let dot = weights.intercept;
  for (const key of FEATURE_ORDER) {
    const coefficient = weights.coefficients[key];
    if (typeof coefficient !== "number") return null;
    dot += coefficient * features[key];
  }
  return sigmoid(dot);
}
