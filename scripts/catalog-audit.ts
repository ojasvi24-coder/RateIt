import "dotenv/config";
import { writeFileSync, readFileSync } from "node:fs";
import { prisma } from "../lib/db";
import { getMinQualifyingReviews } from "../lib/catalog/config";
import {
  HIDDEN_REASON_LABELS,
  customerFacingWhere,
  hiddenReasons,
  type HiddenReason,
} from "../lib/matching/eligibility";

/**
 * Read-only report on what shoppers can see and why the rest is hidden.
 *
 *   npm run catalog:audit
 *   npm run catalog:audit -- --save baseline.json      (snapshot per-product visibility)
 *   npm run catalog:audit -- --compare baseline.json   (how many hidden listings were recovered)
 *
 * "Legacy visible" is the gate before this cleanup (published, real data, U.S. verified).
 * "Visible now" is the shared gate in lib/matching/eligibility.ts. Each hidden product is
 * counted once under its FIRST failing check (primary reason) and also once per failing
 * check (all reasons), so nothing is hidden by a double count.
 *
 * Also verifies that the in-memory gate and the database filter agree on every product.
 * Fictional demo rows are excluded from every count (they are never customer-facing).
 */

interface Row {
  slug: string;
  category: string;
  legacyVisible: boolean;
  visible: boolean;
  reasons: HiddenReason[];
}

function flag(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main(): Promise<void> {
  const products = await prisma.product.findMany({
    select: {
      slug: true,
      category: true,
      status: true,
      dataOrigin: true,
      availabilityCountry: true,
      priceCurrency: true,
      priceAmountCents: true,
      qualifyingReviewCount: true,
      images: { select: { url: true, kind: true, broken: true } },
    },
  });

  const rows: Row[] = [];
  let fictional = 0;
  for (const p of products) {
    if (p.dataOrigin === "fictional_seed") {
      fictional++;
      continue;
    }
    const reasons = hiddenReasons(p);
    rows.push({
      slug: p.slug,
      category: p.category,
      legacyVisible: p.status === "published" && p.availabilityCountry === "US",
      visible: reasons.length === 0,
      reasons,
    });
  }

  // The in-memory gate and the database filter must agree.
  const dbVisible = new Set(
    (await prisma.product.findMany({ where: customerFacingWhere(), select: { slug: true } })).map((p) => p.slug),
  );
  const memVisible = new Set(rows.filter((r) => r.visible).map((r) => r.slug));
  const disagreements = [...memVisible].filter((s) => !dbVisible.has(s)).length + [...dbVisible].filter((s) => !memVisible.has(s)).length;

  const categories = [...new Set(rows.map((r) => r.category))].sort();
  const reasonOrder = Object.keys(HIDDEN_REASON_LABELS) as HiddenReason[];
  const table: Record<string, Record<string, number>> = {};
  const totals: Record<string, number> = { listings: 0, legacyVisible: 0, visibleNow: 0 };
  for (const r of reasonOrder) totals[`primary:${r}`] = 0;

  for (const category of categories) {
    const inCat = rows.filter((r) => r.category === category);
    const line: Record<string, number> = {
      listings: inCat.length,
      legacyVisible: inCat.filter((r) => r.legacyVisible).length,
      visibleNow: inCat.filter((r) => r.visible).length,
    };
    for (const reason of reasonOrder) {
      line[`primary:${reason}`] = inCat.filter((r) => r.reasons[0] === reason).length;
    }
    table[category] = line;
    for (const k of Object.keys(line)) totals[k] += line[k];
  }
  table.TOTAL = totals;

  console.log(`Minimum distinct substantive reviews: ${getMinQualifyingReviews()}`);
  console.log(`Fictional demo rows excluded from all counts: ${fictional}`);
  console.log(`In-memory gate vs database filter disagreements: ${disagreements}`);
  console.log("\nPer category (hidden columns = primary reason, first failing check):");
  console.table(table);

  const allReasons: Record<string, number> = {};
  for (const reason of reasonOrder) allReasons[reason] = rows.filter((r) => r.reasons.includes(reason)).length;
  console.log("Hidden products failing each check (a product can fail several):");
  console.table(Object.fromEntries(reasonOrder.map((r) => [HIDDEN_REASON_LABELS[r], allReasons[r]])));

  const savePath = flag("save");
  if (savePath) {
    writeFileSync(
      savePath,
      JSON.stringify({ savedAt: new Date().toISOString(), rows, table, allReasons }, null, 2),
    );
    console.log(`Saved snapshot to ${savePath}`);
  }

  const comparePath = flag("compare");
  if (comparePath) {
    const before = JSON.parse(readFileSync(comparePath, "utf8")) as { rows: Row[] };
    const beforeBySlug = new Map(before.rows.map((r) => [r.slug, r]));
    const recovered = rows.filter((r) => r.visible && beforeBySlug.get(r.slug) && !beforeBySlug.get(r.slug)!.visible);
    const lost = rows.filter((r) => !r.visible && beforeBySlug.get(r.slug)?.visible);
    const byCat: Record<string, number> = {};
    for (const r of recovered) byCat[r.category] = (byCat[r.category] ?? 0) + 1;
    console.log(`\nCompared with ${comparePath}:`);
    console.log(`  Recovered (hidden then, visible now): ${recovered.length}`, byCat);
    console.log(`  Newly hidden (visible then, hidden now): ${lost.length}`);
  }

  if (disagreements > 0) process.exitCode = 1;
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? (error.stack ?? error.message) : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
