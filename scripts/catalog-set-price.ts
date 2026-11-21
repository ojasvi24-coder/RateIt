import "dotenv/config";
import { config as loadEnv } from "dotenv";

loadEnv({ path: ".env.local" });
import { readFileSync } from "node:fs";
import { prisma } from "../lib/db";
import { customerFacingWhere } from "../lib/matching/eligibility";
import { invalidateCategoryIndex } from "../lib/catalog/categoryIndex";

/**
 * Enter a price you checked yourself on the product's Amazon page. RateIt's prices come from a
 * 2023 dataset snapshot and cannot be refreshed automatically: reading live Amazon pages is
 * scraping a marketplace, which this project does not do (CLAUDE.md rule 8). This script is the
 * honest alternative for a handful of products: you look at Amazon, you type the number, and the
 * product shows "Checked on Amazon (month year)" beside it instead of "Listed price".
 *
 *   npm run catalog:set-price -- <slug> <price>              show what would change
 *   npm run catalog:set-price -- <slug> <price> --apply      save it
 *   npm run catalog:set-price -- --csv prices.csv --apply    many at once (lines: slug,price)
 *
 * Prices are US dollars, for example 24.99. Only customer-facing products can be updated. One
 * UPDATE per product, and nothing runs without --apply.
 */

const MAX_PRICE_DOLLARS = 100000;

function parseDollars(raw: string): number | null {
  const cleaned = raw.trim().replace(/^\$/, "").replace(/,/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const value = Number(cleaned);
  return value > 0 && value <= MAX_PRICE_DOLLARS ? Math.round(value * 100) : null;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const csvIndex = args.indexOf("--csv");
  const pairs: [string, string][] = [];
  if (csvIndex >= 0) {
    const text = readFileSync(args[csvIndex + 1], "utf8");
    for (const line of text.split(/\r?\n/)) {
      // Only the first two columns are read (slug, price), so a sheet with extra columns, even quoted
      // ones containing commas, works. A row with an empty price is skipped.
      const [slug, price] = line.split(",").map((s) => s.trim().replace(/^"|"$/g, ""));
      if (slug && price && slug.toLowerCase() !== "slug") pairs.push([slug, price]);
    }
  } else {
    const positional = args.filter((a) => !a.startsWith("--"));
    if (positional.length >= 2) pairs.push([positional[0], positional[1]]);
  }
  if (pairs.length === 0 && csvIndex >= 0) {
    console.error("No prices are filled in yet. Type a price into the price column of the sheet and run this again.");
    return;
  }
  if (pairs.length === 0) {
    console.error("Usage: npm run catalog:set-price -- <slug> <price> [--apply]   or   --csv prices.csv [--apply]");
    process.exitCode = 1;
    return;
  }

  const today = new Date().toISOString().slice(0, 10);
  const categories = new Set<string>();
  let changed = 0;
  for (const [slug, rawPrice] of pairs) {
    const cents = parseDollars(rawPrice);
    if (cents === null) {
      console.error(`  skip ${slug}: "${rawPrice}" is not a USD price like 24.99`);
      continue;
    }
    const product = await prisma.product.findFirst({
      where: { slug, ...customerFacingWhere() },
      select: { id: true, name: true, category: true, priceAmountCents: true },
    });
    if (!product) {
      console.error(`  skip ${slug}: not found or not customer-facing`);
      continue;
    }
    const before = product.priceAmountCents != null ? `$${(product.priceAmountCents / 100).toFixed(2)}` : "no price";
    console.error(`  ${product.name.slice(0, 60)}: ${before} -> $${(cents / 100).toFixed(2)}`);
    if (apply) {
      await prisma.product.update({
        where: { id: product.id },
        data: {
          priceAmountCents: cents,
          priceCurrency: "USD",
          priceText: `Price checked on Amazon by hand (${today})`,
          priceObservedAt: new Date(),
        },
      });
      categories.add(product.category);
      changed++;
    }
  }
  for (const category of categories) invalidateCategoryIndex(category);
  console.error(apply ? `Updated ${changed} product(s). Restart a running server to refresh its in-memory category index.` : "Dry run. Add --apply to save.");
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? (error.stack ?? error.message) : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
