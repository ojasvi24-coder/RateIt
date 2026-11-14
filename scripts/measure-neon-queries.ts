import "dotenv/config";
import { config as loadEnv } from "dotenv";

loadEnv({ path: ".env.local" });
import { readFileSync } from "node:fs";
import path from "node:path";
import { prisma } from "../lib/db";
import { measureQueries } from "../lib/dbStats";
import { invalidateCategoryIndex, getCategoryIndex } from "../lib/catalog/categoryIndex";
import { loadProductPageData } from "../lib/products/pageData";
import { getProductSummary } from "../lib/assistant/productSummary";
import { answerProductQuestion } from "../lib/assistant/productAsk";
import { clearLocalAnswerCache } from "../lib/cache/answerCache";
import { createCommunityReview, deleteCommunityReview, updateCommunityReview } from "../lib/community/service";

/**
 * Measures how many SQL statements each user-facing operation sends to Neon. Every statement on
 * every pooled connection is counted (including BEGIN and COMMIT), so these are observed round
 * trips, not estimates.
 *
 *   npm run catalog:measure
 *
 * Scenarios: a product page (cold category index, then warm), the AI summary on a cache hit, an
 * uncached comparison question and the same question repeated, and a review submission, edit and
 * delete (on a throwaway product that is removed afterwards). It picks its two products from the
 * local snapshot, so choosing them costs no query. Spends a few model calls.
 */

const snapshot = JSON.parse(readFileSync(path.join(".cache", "snapshot", "catalog-snapshot.json"), "utf8")) as {
  products: { slug: string; category: string; qualifyingReviewCount: number; evidence: Record<string, unknown> }[];
  sampleSlugs: string[];
};
const electronics = snapshot.sampleSlugs.map((s) => snapshot.products.find((p) => p.slug === s)!).filter((p) => p.category === "electronics" && p.qualifyingReviewCount >= 20);
const [first, second] = electronics;

interface Row {
  scenario: string;
  statements: number;
  ms: number;
  note: string;
}
const rows: Row[] = [];
async function measure<T>(scenario: string, note: string, fn: () => Promise<T>): Promise<T> {
  const t0 = Date.now();
  const { result, statements } = await measureQueries(fn);
  rows.push({ scenario, statements, ms: Date.now() - t0, note });
  return result;
}

async function main(): Promise<void> {
  console.error(`Products: ${first.slug.slice(0, 40)} and ${second.slug.slice(0, 40)}`);

  // ---- Product page ----
  invalidateCategoryIndex();
  await measure("Product page, cold category index", "first view on this server instance", () => loadProductPageData(first.slug, null, null));
  await measure("Product page, warm category index", "any later view in the next 10 minutes", () => loadProductPageData(first.slug, null, null));
  await measure("Product page for a different product, warm index", "same category", () => loadProductPageData(second.slug, null, null));

  // ---- Summary: miss (one-time) then hit ----
  const page = (await loadProductPageData(first.slug, null, null))!;
  const sourceFor = (data: NonNullable<typeof page>) => ({
    product: data.product,
    dbId: data.row.id,
    reviewVersion: data.row.reviewVersion,
    qualifyingReviewCount: data.row.qualifyingReviewCount,
    cached: data.row.aiSummary ? { payload: data.row.aiSummary.payload, reviewCountAtGen: data.row.aiSummary.reviewCountAtGen, generatedAt: data.row.aiSummary.generatedAt } : null,
  });
  const generated = await measure("AI summary, cache miss (one time per product and per review change)", "reads reviews, one model call, stores the summary", () => getProductSummary(sourceFor(page)));
  const fresh = (await loadProductPageData(first.slug, null, null))!;
  const hit = await measure("AI summary, cache hit", "uses the row the page already loaded", () => getProductSummary(sourceFor(fresh)));
  console.error(`summary generated: ${Boolean(generated)}, hit served from cache: ${hit?.cached === true}`);

  // ---- Comparison question ----
  clearLocalAnswerCache();
  const request = {
    slugs: [first.slug, second.slug],
    kind: "which_fits" as const,
    question: `Which one fits my priorities better? (measurement ${Date.now()})`,
    priorities: ["performance", "price"],
    budgetCents: null,
    reviewVersions: { [first.slug]: page.row.reviewVersion, [second.slug]: (await loadProductPageData(second.slug, null, null))!.row.reviewVersion },
  };
  const uncached = await measure("Comparison question, uncached", "reads both products and their strongest reviews in one batch, one model call", () => answerProductQuestion(request));
  const repeated = await measure("Comparison question, repeated", "same products, question, priorities, budget and review versions", () => answerProductQuestion(request));
  console.error(`uncached ok: ${uncached.ok}, repeat served from cache: ${repeated.ok && repeated.cached}`);

  // ---- Review write on a throwaway product ----
  const stamp = Date.now();
  const slug = `measure-community-${stamp}`;
  const product = await prisma.product.create({
    data: {
      slug,
      category: "electronics",
      name: `Measurement product ${stamp}`,
      brand: "Measure",
      summary: "Throwaway product for the Neon measurement script.",
      status: "published",
      dataOrigin: "real_import",
      availabilityCountry: "US",
      priceCurrency: "USD",
      priceAmountCents: 1500,
      qualifyingReviewCount: 5,
      images: { create: [{ url: `https://m.media-amazon.com/images/I/${slug}.jpg`, kind: "official" }] },
    },
  });
  const seed = [
    "The battery lasts about 9 hours of video playback and charges fully in under two hours.",
    "My left earcup cracked after three months of daily use in a gym bag, otherwise the fit is fine.",
    "Connecting over bluetooth took ten seconds and the signal stayed stable across my whole apartment.",
    "The screen is bright enough outdoors but the speaker volume tops out lower than my old model.",
    "After two weeks of commuting the cushion still feels comfortable and the noise cancelling works.",
  ];
  try {
    for (const [i, text] of seed.entries()) {
      await prisma.review.create({ data: { productId: product.id, sourceProvider: "measure", sourceName: "Measure", text: `${text} (${slug})`, contentHash: `${slug}-${i}`, rating: 4, ratingScale: 5 } });
    }
    const key = `measure-author-${stamp}`;
    await measure("Review submission (create)", "one read of the product and its reviews, then one transaction", () => createCommunityReview(slug, key, { rating: 4, text: "I used it daily for a month: the battery lasted about two days and the screen stayed bright outside." }));
    await measure("Review edit", "one read, then one transaction", () => updateCommunityReview(slug, key, { rating: 5, text: "Update after three months: the battery still lasts about a day and a half and the hinge feels sturdy." }));
    await measure("Review delete", "one read, then one transaction", () => deleteCommunityReview(slug, key));
  } finally {
    await prisma.review.deleteMany({ where: { productId: product.id } });
    await prisma.product.delete({ where: { id: product.id } });
  }

  // ---- Ranking ----
  invalidateCategoryIndex("electronics");
  await measure("Ranking a category (/api/rank), cold index", "one-time per instance per 10 minutes", () => getCategoryIndex("electronics"));
  await measure("Ranking a category (/api/rank), warm index", "ranking itself runs in the process", () => getCategoryIndex("electronics"));

  console.table(rows.map((r) => ({ scenario: r.scenario, "SQL statements": r.statements, "wall ms": r.ms, note: r.note })));
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? (error.stack ?? error.message) : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
