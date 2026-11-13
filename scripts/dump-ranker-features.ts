import "dotenv/config";
import { readFileSync, writeFileSync } from "node:fs";
import { prisma } from "../lib/db";
import { computeInsight, getAggregateRating, getProduct, reviewsForProduct } from "../lib/matching";
import { extractFeatures, FEATURE_ORDER, featuresToVector } from "../lib/ranking/features";
import type { PriorityKey } from "../lib/types";

/**
 * Computes real feature vectors (lib/ranking/features.ts) for every pair in
 * data/eval/shopper-scenario-pairs.json against the live database, writing
 * data/eval/ranker-training-data.json for scripts/ranker-train/'s Python training script
 * to read. Kept as a separate step from training so the Node-side feature computation
 * (which needs the real app's matching engine) and the Python-side model fitting are
 * cleanly separated, same division already used for the Kaggle dataset inspection scripts.
 *
 * lib/matching imports "server-only" at module scope (a real Next.js guard against
 * importing it into a client bundle), which throws when loaded by plain Node/tsx outside
 * Next's own build. The "server-only" package ships a "react-server" export condition that
 * resolves to a harmless no-op instead; selecting it for this one-off script is legitimate
 * (this script only ever runs server-side, same as the real app), not a workaround of what
 * the guard is actually for.
 *
 * Usage: npm run ranker:dump-features
 */

interface ScenarioPair {
  scenarioId: string;
  categoryId: string;
  priorities: string[];
  budgetCents: number;
  productIdA: string;
  productIdB: string;
  preferred: "A" | "B" | "tie";
}

async function featuresFor(productSlug: string, priorities: PriorityKey[], budgetCents: number) {
  const product = await getProduct(productSlug);
  if (!product) return null;
  const [insight, rating, reviews] = await Promise.all([
    computeInsight({ productId: productSlug, priorities }),
    getAggregateRating(productSlug),
    reviewsForProduct(productSlug),
  ]);
  return extractFeatures(product, insight, rating, reviews, budgetCents);
}

async function main() {
  const pairs = JSON.parse(readFileSync("data/eval/shopper-scenario-pairs.json", "utf-8")) as ScenarioPair[];

  const rows: {
    scenarioId: string;
    preferred: "A" | "B" | "tie";
    // Real product ids, not just feature vectors: scripts/ranker-train/train_ranker.py
    // needs these to group the held-out split by product, so the same listing never
    // appears in both train and test.
    productIdA: string;
    productIdB: string;
    featuresA: number[];
    featuresB: number[];
  }[] = [];
  let skipped = 0;

  for (const pair of pairs) {
    const [featuresA, featuresB] = await Promise.all([
      featuresFor(pair.productIdA, pair.priorities, pair.budgetCents),
      featuresFor(pair.productIdB, pair.priorities, pair.budgetCents),
    ]);
    if (!featuresA || !featuresB) {
      skipped++;
      continue;
    }
    rows.push({
      scenarioId: pair.scenarioId,
      preferred: pair.preferred,
      productIdA: pair.productIdA,
      productIdB: pair.productIdB,
      featuresA: featuresToVector(featuresA),
      featuresB: featuresToVector(featuresB),
    });
  }

  console.error(`Computed features for ${rows.length} pairs (${skipped} skipped: product not found/eligible).`);
  writeFileSync(
    "data/eval/ranker-training-data.json",
    JSON.stringify({ featureOrder: FEATURE_ORDER, rows }, null, 2) + "\n",
  );
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? (error.stack ?? error.message) : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
