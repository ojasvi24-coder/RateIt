import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  FEATURE_NAMES,
  baselineScore,
  categoryContext,
  scenarioFeatures,
  toVector,
  type RankableProduct,
} from "../lib/ranking/evidence";

/**
 * Trains the priority-matching ranker and decides, from held-out data, whether it replaces the
 * baseline. Reads only local files: the snapshot from `npm run catalog:snapshot` and the
 * manual labels in data/eval/priority-labels.json. No database access.
 *
 *   npm run ranker:train
 *
 * Model: pairwise logistic regression on feature differences, P(A preferred) =
 * sigmoid(w . (x_A - x_B)), with no intercept, so swapping A and B flips the prediction exactly.
 * L2-regularized; the strength is chosen by inner cross-validation on training pairs only.
 *
 * Splits keep product families together and keep evaluation products unseen: a family is held
 * out as a whole, training uses only pairs that involve no held-out family, and every pair that
 * involves a held-out family is a test pair. Two evaluations are reported:
 *   - a fixed held-out split (the primary number), and
 *   - family-grouped K-fold cross-validation (all pairs are tested once), because with a few
 *     dozen labels a single split is noisy.
 * The baseline is the existing rule-based score (baselineScore) on exactly the same pairs.
 * The trained ranker is marked active only if it beats the baseline by ACTIVATION_MARGIN on both.
 */

const ACTIVATION_MARGIN = 0.05;
const SEED = "ranker-v2";
const LAMBDAS = [0.001, 0.01, 0.1, 1, 10];
const HELD_OUT_FRACTION = 0.25;
const CV_FOLDS = 6;

interface SnapProduct {
  slug: string;
  category: string;
  subcategory: string | null;
  name: string;
  brand: string;
  priceCents: number | null;
  qualifyingReviewCount: number;
  ratingAverage: number | null;
  evidence: RankableProduct["evidence"];
}
interface Label {
  scenarioId: string;
  category: string;
  priorities: string[];
  a: string;
  b: string;
  preferred: "A" | "B" | "tie";
}

const snapshot = JSON.parse(readFileSync(path.join(".cache", "snapshot", "catalog-snapshot.json"), "utf8")) as { products: SnapProduct[] };
const labels = (JSON.parse(readFileSync(path.join("data", "eval", "priority-labels.json"), "utf8")) as { labels: Label[] }).labels;

const products = new Map<string, RankableProduct & { name: string; brand: string }>(
  snapshot.products.map((p) => [
    p.slug,
    {
      slug: p.slug,
      category: p.category,
      subcategory: p.subcategory,
      priceCents: p.priceCents,
      qualifyingReviewCount: p.qualifyingReviewCount,
      ratingAverage: p.ratingAverage,
      evidence: p.evidence,
      name: p.name,
      brand: p.brand,
    },
  ]),
);
const ctxByCategory = new Map<string, ReturnType<typeof categoryContext>>();
for (const category of new Set(snapshot.products.map((p) => p.category))) {
  ctxByCategory.set(category, categoryContext([...products.values()].filter((p) => p.category === category)));
}

/** brand + the first two meaningful title words: variants of one product line share it. */
function family(slug: string): string {
  const p = products.get(slug)!;
  const brand = p.brand.toLowerCase().replace(/[^a-z0-9]/g, "");
  const words = p.name
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .split(/\s+/)
    .filter((w) => w && w !== brand && !["the", "and", "for", "with", "new", "2023", "2022"].includes(w))
    .slice(0, 2);
  return `${brand}:${words.join("-")}`;
}
const hash01 = (text: string): number => parseInt(createHash("sha256").update(`${SEED}:${text}`).digest("hex").slice(0, 8), 16) / 0xffffffff;

interface Pair {
  id: string;
  fa: string;
  fb: string;
  diff: number[];
  /** +1 when A is preferred, -1 when B is. */
  y: 1 | -1;
  baselineCorrect: number;
}

const usable = labels.filter((l) => l.preferred !== "tie");
const pairs: Pair[] = usable.map((l) => {
  const a = products.get(l.a)!;
  const b = products.get(l.b)!;
  const scenario = { attributes: l.priorities };
  const ctx = ctxByCategory.get(l.category)!;
  const xa = toVector(scenarioFeatures(a, scenario, ctx));
  const xb = toVector(scenarioFeatures(b, scenario, ctx));
  const sa = baselineScore(a, scenario);
  const sb = baselineScore(b, scenario);
  const y = l.preferred === "A" ? 1 : -1;
  const baselineCorrect = sa === sb ? 0.5 : (sa > sb ? 1 : -1) === y ? 1 : 0;
  return { id: l.scenarioId, fa: family(l.a), fb: family(l.b), diff: xa.map((v, i) => v - xb[i]), y, baselineCorrect };
});

const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));
function train(set: Pair[], lambda: number): number[] {
  const dim = FEATURE_NAMES.length;
  const w = new Array<number>(dim).fill(0);
  const lr = 0.5;
  for (let iter = 0; iter < 4000; iter++) {
    const grad = new Array<number>(dim).fill(0);
    for (const p of set) {
      // Mirrored, so (A,B) and (B,A) are the same example: no intercept, exact antisymmetry.
      const margin = p.y * p.diff.reduce((s, v, i) => s + v * w[i], 0);
      const g = -p.y * (1 - sigmoid(margin));
      for (let i = 0; i < dim; i++) grad[i] += g * p.diff[i];
    }
    for (let i = 0; i < dim; i++) w[i] -= lr * (grad[i] / Math.max(1, set.length) + lambda * w[i]);
  }
  return w;
}
function accuracy(set: Pair[], w: number[]): number {
  if (set.length === 0) return NaN;
  let right = 0;
  for (const p of set) {
    const s = p.diff.reduce((sum, v, i) => sum + v * w[i], 0);
    right += s === 0 ? 0.5 : (s > 0 ? 1 : -1) === p.y ? 1 : 0;
  }
  return right / set.length;
}
/** A deliberately naive third reference: prefer the product with the higher average rating. If
 * this matched the trained ranker, the "priority matching" would be adding nothing. */
const RATING_INDEX = FEATURE_NAMES.indexOf("ratingAverage");
function ratingOnlyAccuracy(set: Pair[]): number {
  if (set.length === 0) return NaN;
  let right = 0;
  for (const p of set) {
    const d = p.diff[RATING_INDEX];
    right += d === 0 ? 0.5 : (d > 0 ? 1 : -1) === p.y ? 1 : 0;
  }
  return right / set.length;
}
/** Pairs one ranker gets right and the other gets wrong, so the size of a difference is visible. */
function discordant(set: Pair[], w: number[]): { trainedOnly: number; baselineOnly: number } {
  let trainedOnly = 0;
  let baselineOnly = 0;
  for (const p of set) {
    const s = p.diff.reduce((sum, v, i) => sum + v * w[i], 0);
    const trained = s === 0 ? 0.5 : (s > 0 ? 1 : -1) === p.y ? 1 : 0;
    if (trained > p.baselineCorrect) trainedOnly++;
    else if (trained < p.baselineCorrect) baselineOnly++;
  }
  return { trainedOnly, baselineOnly };
}
const baselineAccuracy = (set: Pair[]) => (set.length ? set.reduce((s, p) => s + p.baselineCorrect, 0) / set.length : NaN);

function foldsByFamily(set: Pair[], k: number): Set<string>[] {
  const fams = [...new Set(set.flatMap((p) => [p.fa, p.fb]))].sort((x, y) => hash01(x) - hash01(y));
  const folds: Set<string>[] = Array.from({ length: k }, () => new Set<string>());
  fams.forEach((f, i) => folds[i % k].add(f));
  return folds;
}
const touches = (p: Pair, fams: Set<string>) => fams.has(p.fa) || fams.has(p.fb);

/** Picks the regularization strength using only `set`, by family-grouped inner CV. */
function chooseLambda(set: Pair[]): number {
  const inner = foldsByFamily(set, 3);
  let best = LAMBDAS[2];
  let bestScore = -1;
  for (const lambda of LAMBDAS) {
    let score = 0;
    let n = 0;
    for (const held of inner) {
      const tr = set.filter((p) => !touches(p, held));
      const te = set.filter((p) => touches(p, held));
      if (tr.length < 5 || te.length === 0) continue;
      score += accuracy(te, train(tr, lambda)) * te.length;
      n += te.length;
    }
    if (n > 0 && score / n > bestScore) {
      bestScore = score / n;
      best = lambda;
    }
  }
  return best;
}

// ---- Fixed held-out split (primary) ----
const allFamilies = [...new Set(pairs.flatMap((p) => [p.fa, p.fb]))];
const heldOutFamilies = new Set(allFamilies.filter((f) => hash01(f) < HELD_OUT_FRACTION));
const trainPairs = pairs.filter((p) => !touches(p, heldOutFamilies));
const testPairs = pairs.filter((p) => touches(p, heldOutFamilies));
const lambdaSplit = chooseLambda(trainPairs);
const wSplit = train(trainPairs, lambdaSplit);
const heldOut = { families: heldOutFamilies.size, trainPairs: trainPairs.length, testPairs: testPairs.length, lambda: lambdaSplit, baselineAccuracy: baselineAccuracy(testPairs), trainedAccuracy: accuracy(testPairs, wSplit), ratingOnlyAccuracy: ratingOnlyAccuracy(testPairs), discordantPairs: discordant(testPairs, wSplit) };

// ---- Family-grouped K-fold CV ----
let cvRight = 0;
let cvBase = 0;
let cvN = 0;
let cvRating = 0;
for (const held of foldsByFamily(pairs, CV_FOLDS)) {
  const tr = pairs.filter((p) => !touches(p, held));
  const te = pairs.filter((p) => touches(p, held));
  if (tr.length < 8 || te.length === 0) continue;
  const w = train(tr, chooseLambda(tr));
  cvRight += accuracy(te, w) * te.length;
  cvBase += baselineAccuracy(te) * te.length;
  cvRating += ratingOnlyAccuracy(te) * te.length;
  cvN += te.length;
}
const cv = { folds: CV_FOLDS, testedPairCount: cvN, baselineAccuracy: cvBase / cvN, trainedAccuracy: cvRight / cvN, ratingOnlyAccuracy: cvRating / cvN, note: "A pair appears in the test set of each fold that holds out one of its two product families, so tested pairs exceed labelled pairs." };

// ---- Final model on all usable pairs ----
const lambdaFinal = chooseLambda(pairs);
const wFinal = train(pairs, lambdaFinal);
const weights = Object.fromEntries(FEATURE_NAMES.map((name, i) => [name, Math.round(wFinal[i] * 1e4) / 1e4]));

const active =
  heldOut.trainedAccuracy >= heldOut.baselineAccuracy + ACTIVATION_MARGIN && cv.trainedAccuracy >= cv.baselineAccuracy + ACTIVATION_MARGIN;

const evalResult = {
  version: "v2",
  trainedAt: new Date().toISOString().slice(0, 10),
  labels: { total: labels.length, ties: labels.length - usable.length, used: usable.length, annotator: "single annotator, not independent of the author" },
  heldOut,
  crossValidation: cv,
  finalLambda: lambdaFinal,
  activationMargin: ACTIVATION_MARGIN,
  active,
  caveats: [
    "About 48 labelled pairs from one annotator; differences of a few pairs are within noise.",
    "Most products are their own family, so the family split is close to a product-level split.",
    "Labels are cross-type comparisons inside the Electronics list, which is how that list is ranked.",
  ],
};

writeFileSync(path.join("lib", "ranking", "rankerWeightsV2.json"), JSON.stringify({ version: `v2-${evalResult.trainedAt}`, featureNames: [...FEATURE_NAMES], weights }, null, 2) + "\n");
writeFileSync(path.join("data", "eval", "priority-ranker-eval.json"), JSON.stringify(evalResult, null, 2) + "\n");

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
console.log(`Usable labelled pairs: ${usable.length} (ties excluded: ${labels.length - usable.length})`);
console.log(`Held-out split: ${heldOut.testPairs} test pairs, ${heldOut.trainPairs} train pairs, ${heldOut.families} held-out families, lambda ${heldOut.lambda}`);
console.log(`  baseline ${pct(heldOut.baselineAccuracy)}  trained ${pct(heldOut.trainedAccuracy)}  rating-only ${pct(heldOut.ratingOnlyAccuracy)}  (trained right/baseline wrong: ${heldOut.discordantPairs.trainedOnly}, baseline right/trained wrong: ${heldOut.discordantPairs.baselineOnly})`);
console.log(`Family-grouped ${CV_FOLDS}-fold CV over ${cv.testedPairCount} test pairs: baseline ${pct(cv.baselineAccuracy)}  trained ${pct(cv.trainedAccuracy)}  rating-only ${pct(cv.ratingOnlyAccuracy)}`);
console.log(`Final weights (lambda ${lambdaFinal}):`, weights);
console.log(`Active ranker: ${active ? "TRAINED" : "BASELINE (trained did not beat it by the margin on both evaluations)"}`);
