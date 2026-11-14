import "dotenv/config";
import { config as loadEnv } from "dotenv";

loadEnv({ path: ".env.local" });
import { prisma } from "../lib/db";
import { looksLikeAccessory } from "../lib/catalog/accessoryRules";
import { invalidateCategoryIndex } from "../lib/catalog/categoryIndex";

/**
 * Hides accessories (case covers, cables, adapters, standalone chargers) from the headphones
 * category. Hiding sets status to "hidden", so the shared eligibility gate drops them from every
 * customer-facing surface; nothing is deleted and setting status back to "published" restores one.
 *
 *   npm run catalog:hide-accessories            list what would be hidden (changes nothing)
 *   npm run catalog:hide-accessories -- --apply hide them (one UPDATE)
 */

const CATEGORY = "headphones";

async function main(): Promise<void> {
  const apply = process.argv.includes("--apply");
  const rows = await prisma.product.findMany({ where: { category: CATEGORY, status: "published" }, select: { id: true, name: true } });
  const accessories = rows.filter((r) => looksLikeAccessory(r.name));
  console.error(`${CATEGORY}: ${rows.length} published, ${accessories.length} look like accessories`);
  for (const a of accessories) console.error(`  - ${a.name.slice(0, 110)}`);
  if (!apply) {
    console.error("Dry run. Add --apply to hide them.");
    return;
  }
  const result = await prisma.product.updateMany({ where: { id: { in: accessories.map((a) => a.id) } }, data: { status: "hidden" } });
  invalidateCategoryIndex(CATEGORY);
  console.error(`Hidden ${result.count} product(s). Restart a running server to refresh its in-memory category index.`);
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? (error.stack ?? error.message) : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
