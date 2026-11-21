import "dotenv/config";
import { config as loadEnv } from "dotenv";

loadEnv({ path: ".env.local" });
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { prisma } from "../lib/db";
import { customerFacingWhere } from "../lib/matching/eligibility";
import { getAllCategoryConfigs } from "../lib/matching/categories";
import { getCategoryIndex } from "../lib/catalog/categoryIndex";
import { rankProducts } from "../lib/ranking/trained";
import { toCsv } from "../lib/catalog/csv";
import { parseNote } from "../lib/catalog/listingChecks";
import { buildCheckPrompt } from "../lib/catalog/checkPrompt";

/**
 * Builds the sheet of listings to check next. It picks what shoppers see first: in each category,
 * the products the ranker puts at the top for the category's default priorities (the same order the
 * Find page opens with), skipping any product checked in the last 30 days. Each row has the price
 * RateIt shows now, the product's Amazon link, and an empty price column.
 *
 *   npm run catalog:price-sheet                  8 products per category not checked recently
 *   npm run catalog:price-sheet -- --per 12      12 per category
 *   npm run catalog:price-sheet -- --recheck     only products last found "unavailable" 30 or more days ago
 *
 * Then: give the rows to your browser assistant (see the prompt in the project notes), save what it
 * returns as a CSV with the columns n,price,note, and run
 *   npm run catalog:apply-checks -- --results <that file>
 *
 * The sheet replaces .cache/price-sheet.csv (the old one is kept as price-sheet.previous.csv), and
 * results are matched back by row number, so apply a batch before making the next sheet. RateIt
 * never reads Amazon's pages itself (CLAUDE.md rule 8). Two small reads plus the in-memory index.
 */

const RECENT_DAYS = 30;
const OUT = path.join(".cache", "price-sheet.csv");

function daysSince(date: string): number {
  return Math.floor((Date.now() - Date.parse(`${date}T00:00:00Z`)) / 86_400_000);
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const perIndex = args.indexOf("--per");
  const per = perIndex >= 0 && Number.isInteger(Number(args[perIndex + 1])) ? Math.max(1, Number(args[perIndex + 1])) : 8;
  const recheck = args.includes("--recheck");

  // 1. Candidate order: what the Find page shows first, per category (ranker, default priorities).
  const candidates: { slug: string; category: string }[] = [];
  for (const cfg of getAllCategoryConfigs()) {
    const index = await getCategoryIndex(cfg.category);
    if (index.products.length === 0) continue;
    const ranked = rankProducts(index.products, {
      filters: { category: cfg.category, budgetCents: null, subcategoryValues: null },
      scenario: { attributes: cfg.priorities.slice(0, 3).map((p) => p.attribute) },
      labels: {},
    });
    for (const r of ranked) candidates.push({ slug: r.slug, category: cfg.category });
  }

  // 2. Facts and check history for the candidates, in two reads.
  const slugs = candidates.map((c) => c.slug);
  const [products, checks] = await Promise.all([
    prisma.product.findMany({
      where: { slug: { in: slugs }, ...customerFacingWhere() },
      select: { slug: true, name: true, category: true, priceAmountCents: true, priceText: true, identifiers: { where: { type: "asin" }, select: { value: true }, take: 1 } },
    }),
    prisma.feedbackSubmission.findMany({ where: { whereYouResearched: "listing-check", whatYouBought: { in: slugs } }, select: { whatYouBought: true, whatWasConfusing: true } }),
  ]);
  const bySlug = new Map(products.map((p) => [p.slug, p]));
  const lastCheck = new Map<string, { note: string; date: string }>();
  for (const c of checks) {
    const [noteRaw, date] = c.whatWasConfusing.split("|");
    const prior = lastCheck.get(c.whatYouBought);
    if (!prior || (date ?? "") > prior.date) lastCheck.set(c.whatYouBought, { note: parseNote(noteRaw).note, date: date ?? "" });
  }

  // 3. Choose.
  const taken = new Map<string, number>();
  const picked: typeof products = [];
  for (const c of candidates) {
    const p = bySlug.get(c.slug);
    if (!p) continue;
    const last = lastCheck.get(p.slug);
    const handChecked = (p.priceText ?? "").startsWith("Price checked on Amazon");
    if (recheck) {
      if (!(last?.note === "unavailable" && daysSince(last.date) >= RECENT_DAYS)) continue;
    } else {
      if (handChecked || (last && daysSince(last.date) < RECENT_DAYS)) continue;
      if ((taken.get(p.category) ?? 0) >= per) continue;
    }
    taken.set(p.category, (taken.get(p.category) ?? 0) + 1);
    picked.push(p);
  }

  // "price" is the second column on purpose: scripts/catalog-set-price.ts reads the first two.
  const rows = [["slug", "price", "name", "price_now_on_rateit", "amazon_link", "category"]];
  for (const p of picked) {
    const asin = p.identifiers[0]?.value;
    rows.push([p.slug, "", p.name.slice(0, 90), p.priceAmountCents != null ? (p.priceAmountCents / 100).toFixed(2) : "", asin ? `https://www.amazon.com/dp/${asin}` : "", p.category]);
  }
  mkdirSync(path.dirname(OUT), { recursive: true });
  if (existsSync(OUT)) copyFileSync(OUT, path.join(".cache", "price-sheet.previous.csv"));
  writeFileSync(OUT, toCsv(rows), "utf8");
  // The prompt for the browser assistant, with these same rows inside, so the two always match.
  writeFileSync(path.join(".cache", "check-prompt.txt"), buildCheckPrompt(picked.map((p, i) => ({ n: i + 1, name: p.name.slice(0, 90), link: rows[i + 1][4] }))), "utf8");

  const summary = [...taken.entries()].map(([c, n]) => `${c}: ${n}`).join(", ") || "none";
  console.error(`Wrote ${picked.length} products to ${OUT} (${summary}).${recheck ? " (re-check mode)" : ""}`);
  if (picked.length === 0) console.error(recheck ? "Nothing is due for a re-check yet." : "Everything near the top has been checked in the last 30 days.");
  else console.error("The prompt is in .cache/check-prompt.txt. Row numbers are the n the results must use: apply this batch before making another sheet.");
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? (error.stack ?? error.message) : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
