import "dotenv/config";
import { config as loadEnv } from "dotenv";

loadEnv({ path: ".env.local" });
import { prisma } from "../lib/db";
import { invalidateCategoryIndex } from "../lib/catalog/categoryIndex";

/**
 * Reviews "Link not working?" reports from shoppers. RateIt cannot check whether an Amazon page
 * still exists (that would mean crawling a marketplace, which this project does not do), so
 * shoppers are the signal and you decide. Open the product's Shop link yourself before hiding it.
 *
 *   npm run catalog:link-reports                       list reported products, most reports first
 *   npm run catalog:link-reports -- --hide-at 3 --apply   hide products with 3 or more reports
 *   npm run catalog:link-reports -- --clear <slug> --apply   delete the reports for a product
 *
 * Hiding sets status to "hidden", so the product leaves every customer-facing surface; nothing is
 * deleted, and setting status back to "published" restores it. Reading is one grouped query.
 */

const KIND = "link-report";

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const valueAfter = (flag: string) => args[args.indexOf(flag) + 1];

  if (args.includes("--clear")) {
    const slug = valueAfter("--clear");
    const count = await prisma.feedbackSubmission.count({ where: { whereYouResearched: KIND, whatYouBought: slug } });
    console.error(`${count} report(s) for ${slug}`);
    if (apply && count > 0) {
      const result = await prisma.feedbackSubmission.deleteMany({ where: { whereYouResearched: KIND, whatYouBought: slug } });
      console.error(`Deleted ${result.count}.`);
    } else if (!apply) console.error("Dry run. Add --apply to delete them.");
    return;
  }

  const groups = await prisma.feedbackSubmission.groupBy({
    by: ["whatYouBought"],
    where: { whereYouResearched: KIND },
    _count: { _all: true },
    _max: { submittedAt: true },
    orderBy: { _count: { whatYouBought: "desc" } },
  });
  if (groups.length === 0) {
    console.error("No link reports.");
    return;
  }
  const products = await prisma.product.findMany({
    where: { slug: { in: groups.map((g) => g.whatYouBought) } },
    select: { slug: true, name: true, status: true },
  });
  const bySlug = new Map(products.map((p) => [p.slug, p]));
  for (const g of groups) {
    const p = bySlug.get(g.whatYouBought);
    console.error(`  ${String(g._count._all).padStart(3)} report(s)  ${p ? `${p.status.padEnd(9)} ${p.name.slice(0, 70)}` : "(product not found)"}  [${g.whatYouBought.slice(0, 40)}]  last ${g._max.submittedAt?.toISOString().slice(0, 10)}`);
  }

  const hideAt = Number(valueAfter("--hide-at"));
  if (!Number.isInteger(hideAt) || hideAt < 1) {
    console.error("Add --hide-at N (and --apply) to hide products with N or more reports.");
    return;
  }
  const targets = groups.filter((g) => g._count._all >= hideAt && bySlug.get(g.whatYouBought)?.status === "published").map((g) => g.whatYouBought);
  console.error(`${targets.length} published product(s) have ${hideAt} or more reports.`);
  if (targets.length === 0) return;
  if (!apply) {
    console.error("Dry run. Add --apply to hide them.");
    return;
  }
  const rows = await prisma.product.findMany({ where: { slug: { in: targets } }, select: { category: true } });
  const result = await prisma.product.updateMany({ where: { slug: { in: targets } }, data: { status: "hidden" } });
  for (const category of new Set(rows.map((r) => r.category))) invalidateCategoryIndex(category);
  console.error(`Hidden ${result.count} product(s). Restart a running server to refresh its in-memory category index.`);
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? (error.stack ?? error.message) : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
