import "dotenv/config";
import { config as loadEnv } from "dotenv";

loadEnv({ path: ".env.local" });
import { prisma } from "../lib/db";
import { customerFacingWhere } from "../lib/matching/eligibility";
import { looksLikeNonProduct } from "../lib/catalog/nonProductRules";
import { invalidateCategoryIndex } from "../lib/catalog/categoryIndex";

/**
 * Hides listings that are not products a shopper reviews: digital gift cards and codes, and
 * editions sold for another country (a UK or German version of a game). Hiding sets status to
 * "hidden", so the shared eligibility gate drops them everywhere; nothing is deleted, and setting
 * status back to "published" restores one. One read, and one UPDATE only with --apply.
 *
 *   npm run catalog:hide-nonproducts            list what would be hidden (changes nothing)
 *   npm run catalog:hide-nonproducts -- --apply hide them
 */

async function main(): Promise<void> {
  const apply = process.argv.includes("--apply");
  const rows = await prisma.product.findMany({ where: customerFacingWhere(), select: { id: true, name: true, category: true } });
  const matches = rows.filter((r) => looksLikeNonProduct(r.name));
  console.error(`${rows.length} customer-facing products, ${matches.length} look like non-products`);
  for (const m of matches) console.error(`  - ${m.category.padEnd(22)} ${m.name.slice(0, 90)}`);
  if (matches.length === 0) return;
  if (!apply) {
    console.error("Dry run. Add --apply to hide them.");
    return;
  }
  const result = await prisma.product.updateMany({ where: { id: { in: matches.map((m) => m.id) } }, data: { status: "hidden" } });
  for (const category of new Set(matches.map((m) => m.category))) invalidateCategoryIndex(category);
  console.error(`Hidden ${result.count} product(s). Restart a running server to refresh its in-memory category index.`);
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? (error.stack ?? error.message) : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
