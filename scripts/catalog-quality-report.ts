import "dotenv/config";
import { config as loadEnv } from "dotenv";

loadEnv({ path: ".env.local" });
import { prisma } from "../lib/db";
import { Prisma } from "../lib/generated/prisma/client";
import { customerFacingWhere } from "../lib/matching/eligibility";
import { invalidateCategoryIndex } from "../lib/catalog/categoryIndex";

/**
 * How good the reviews are, not how many. For every customer-facing product it measures, in the
 * database (the review text never leaves it):
 *   - the share of reviews that are detailed (the stored count the visibility gate uses, over the
 *     reviews on file),
 *   - the average length in words,
 *   - how many reviews say how long the reviewer used the product,
 *   - reviews that repeat another review of the same product, and reviews whose exact text also
 *     appears on other products (Amazon shares reviews across variants).
 * Then it rolls up per category and lists the products with the lowest detailed share.
 *
 *   npm run catalog:quality-report                       the report (two small queries)
 *   npm run catalog:quality-report -- --hide-below 0.3   also list products under a 30% share
 *   npm run catalog:quality-report -- --hide-below 0.3 --apply   hide them
 *
 * Hiding sets status to "hidden" (nothing is deleted). Run it monthly and watch the trend.
 */

interface ProductStat {
  pid: string;
  total: number;
  avg_words: number;
  with_duration: number;
  dup_within: number;
}

const pct = (n: number, d: number) => (d === 0 ? "n/a" : `${Math.round((n / d) * 100)}%`);

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const belowIndex = args.indexOf("--hide-below");
  const hideBelow = belowIndex >= 0 ? Number(args[belowIndex + 1]) : null;

  // Which products count comes from the one shared eligibility rule, not a copy of it here.
  const products = await prisma.product.findMany({
    where: customerFacingWhere(),
    select: { id: true, slug: true, name: true, category: true, qualifyingReviewCount: true },
  });
  const ids = products.map((p) => p.id);

  const stats = await prisma.$queryRaw<ProductStat[]>(Prisma.sql`
    select r."productId" as pid,
           count(*)::int as total,
           coalesce(avg(array_length(regexp_split_to_array(trim(r.text), '\\s+'), 1)), 0)::float as avg_words,
           count(*) filter (where r.text ~* '\\m((\\d+|a|an|one|two|three|four|five|six|few|several|couple)\\s+(day|week|month|year|hour)s?|daily|every day)\\M')::int as with_duration,
           (count(*) - count(distinct md5(lower(r.text))))::int as dup_within
    from "Review" r
    where r."productId" = any(${ids}::text[]) and r.status = 'published'
    group by r."productId"`);
  const shared = await prisma.$queryRaw<{ reviews: number; texts: number }[]>(Prisma.sql`
    select coalesce(sum(c), 0)::int as reviews, count(*)::int as texts from (
      select count(*) as c from "Review"
      where "productId" = any(${ids}::text[]) and status = 'published'
      group by md5(lower(text)) having count(distinct "productId") > 1) t`);

  const byId = new Map(stats.map((s) => [s.pid, s]));
  const rollup = new Map<string, { products: number; reviews: number; detailed: number; words: number; duration: number; dup: number }>();
  const perProduct: { slug: string; name: string; category: string; share: number; total: number; detailed: number }[] = [];
  for (const p of products) {
    const s = byId.get(p.id);
    if (!s) continue;
    const r = rollup.get(p.category) ?? { products: 0, reviews: 0, detailed: 0, words: 0, duration: 0, dup: 0 };
    r.products++;
    r.reviews += s.total;
    r.detailed += Math.min(p.qualifyingReviewCount, s.total);
    r.words += s.avg_words * s.total;
    r.duration += s.with_duration;
    r.dup += s.dup_within;
    rollup.set(p.category, r);
    perProduct.push({ slug: p.slug, name: p.name, category: p.category, share: s.total ? Math.min(p.qualifyingReviewCount, s.total) / s.total : 0, total: s.total, detailed: p.qualifyingReviewCount });
  }

  console.error(`Review quality across ${products.length} customer-facing products\n`);
  console.table(
    [...rollup.entries()].map(([category, r]) => ({
      category,
      products: r.products,
      reviews: r.reviews,
      "detailed share": pct(r.detailed, r.reviews),
      "avg words": Math.round(r.words / Math.max(1, r.reviews)),
      "say how long used": pct(r.duration, r.reviews),
      "repeats in a product": r.dup,
    })),
  );
  console.error(`Reviews whose exact text also appears on another product: ${shared[0]?.reviews ?? 0} (${shared[0]?.texts ?? 0} distinct texts)`);

  const allDetailed = [...rollup.values()].every((r) => r.detailed >= r.reviews);
  if (allDetailed) {
    console.error("");
    console.error(
      "Note: every imported product reads 100% detailed because the import kept only detailed reviews. The measures that vary are average length and how many reviews say how long they used it. The detailed share matters most for community reviews and for any future import.",
    );
  }

  perProduct.sort((a, b) => a.share - b.share || a.name.localeCompare(b.name));
  console.error("\nLowest detailed share (detailed reviews / reviews on file):");
  for (const p of perProduct.slice(0, 10)) console.error(`  ${pct(p.detailed, p.total).padStart(4)}  ${p.detailed}/${p.total}  ${p.category.padEnd(22)} ${p.name.slice(0, 60)}`);

  if (hideBelow !== null && Number.isFinite(hideBelow)) {
    const thin = perProduct.filter((p) => p.share < hideBelow);
    console.error(`\n${thin.length} product(s) under a ${Math.round(hideBelow * 100)}% detailed share.`);
    if (thin.length > 0 && !apply) console.error("Dry run. Add --apply to hide them.");
    if (thin.length > 0 && apply) {
      const result = await prisma.product.updateMany({ where: { slug: { in: thin.map((p) => p.slug) } }, data: { status: "hidden" } });
      for (const category of new Set(thin.map((p) => p.category))) invalidateCategoryIndex(category);
      console.error(`Hidden ${result.count} product(s). Restart a running server to refresh its in-memory category index.`);
    }
  }
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? (error.stack ?? error.message) : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
