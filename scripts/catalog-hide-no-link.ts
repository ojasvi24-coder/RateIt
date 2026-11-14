import "dotenv/config";
import { config as loadEnv } from "dotenv";

loadEnv({ path: ".env.local" });
import { prisma } from "../lib/db";
import { customerFacingWhere } from "../lib/matching/eligibility";
import { invalidateCategoryIndex } from "../lib/catalog/categoryIndex";

/**
 * Finds customer-facing products whose Shop button would have nowhere to go (no stored ASIN, or
 * one that is not a valid Amazon id) and hides them, so every product shown has a link to its
 * original listing. Hiding sets status to "hidden"; nothing is deleted, and setting status back to
 * "published" restores one. One read, and one UPDATE only with --apply.
 *
 *   npm run catalog:hide-no-link                     list products with no usable link
 *   npm run catalog:hide-no-link -- --apply          hide them
 *   npm run catalog:hide-no-link -- --slugs a,b --apply
 *       also hide specific products (for example ones whose Amazon page you found to be gone)
 *
 * This script never contacts Amazon: whether a listing is still live cannot be checked without
 * crawling a marketplace, which this project does not do (CLAUDE.md rule 8).
 */

const ASIN = /^[A-Z0-9]{10}$/;

async function main(): Promise<void> {
  const apply = process.argv.includes("--apply");
  const slugsArg = process.argv.find((a, i) => process.argv[i - 1] === "--slugs");
  const extra = new Set((slugsArg ?? "").split(",").map((s) => s.trim()).filter(Boolean));

  const rows = await prisma.product.findMany({
    where: customerFacingWhere(),
    select: { id: true, slug: true, name: true, category: true, identifiers: { where: { type: "asin" }, select: { value: true } } },
  });
  const noLink = rows.filter((r) => !r.identifiers.some((i) => ASIN.test(i.value)));
  const named = rows.filter((r) => extra.has(r.slug));
  const targets = [...new Map([...noLink, ...named].map((r) => [r.id, r])).values()];

  console.error(`${rows.length} customer-facing products; ${noLink.length} with no usable link; ${named.length} named with --slugs`);
  for (const t of targets) console.error(`  - ${t.category}  ${t.name.slice(0, 90)}`);
  for (const slug of extra) if (!rows.some((r) => r.slug === slug)) console.error(`  (not found or already hidden: ${slug})`);
  if (targets.length === 0) return;
  if (!apply) {
    console.error("Dry run. Add --apply to hide them.");
    return;
  }
  const result = await prisma.product.updateMany({ where: { id: { in: targets.map((t) => t.id) } }, data: { status: "hidden" } });
  for (const category of new Set(targets.map((t) => t.category))) invalidateCategoryIndex(category);
  console.error(`Hidden ${result.count} product(s). Restart a running server to refresh its in-memory category index.`);
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? (error.stack ?? error.message) : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
