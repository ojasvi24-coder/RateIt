import "dotenv/config";
import { config as loadEnv } from "dotenv";

loadEnv({ path: ".env.local" });
import { prisma } from "../lib/db";
import { customerFacingWhere } from "../lib/matching/eligibility";
import { parseNote } from "../lib/catalog/listingChecks";

/**
 * The five-minute weekly routine in one screen. Read-only: it changes nothing.
 *
 *   npm run catalog:weekly
 *
 * It shows how much of the catalog has been checked, which products shoppers reported as having a
 * broken link, which reviews were reported, and how many "currently unavailable" listings are due
 * for their monthly re-check, then says what to run next. Three small reads.
 */

const RECHECK_DAYS = 30;

const daysSince = (date: string) => Math.floor((Date.now() - Date.parse(`${date}T00:00:00Z`)) / 86_400_000);

async function main(): Promise<void> {
  const [products, hidden, rows] = await Promise.all([
    prisma.product.findMany({ where: customerFacingWhere(), select: { slug: true, priceText: true } }),
    prisma.product.count({ where: { status: "hidden" } }),
    prisma.feedbackSubmission.findMany({
      where: { whereYouResearched: { in: ["link-report", "review-report", "listing-check"] } },
      select: { whereYouResearched: true, whatYouBought: true, whatWasConfusing: true },
    }),
  ]);

  // ---- coverage of checks ----
  const lastCheck = new Map<string, { note: string; date: string }>();
  for (const r of rows.filter((x) => x.whereYouResearched === "listing-check")) {
    const [noteRaw, date] = r.whatWasConfusing.split("|");
    const prior = lastCheck.get(r.whatYouBought);
    if (!prior || (date ?? "") > prior.date) lastCheck.set(r.whatYouBought, { note: parseNote(noteRaw).note, date: date ?? "" });
  }
  const checked = products.filter((p) => lastCheck.has(p.slug) || (p.priceText ?? "").startsWith("Price checked on Amazon")).length;
  const due = [...lastCheck.entries()].filter(([slug, c]) => c.note === "unavailable" && daysSince(c.date) >= RECHECK_DAYS && products.some((p) => p.slug === slug)).length;

  console.error(`Catalog: ${products.length} products shown, ${hidden} hidden, ${checked} listings checked (${Math.round((checked / Math.max(1, products.length)) * 100)}%).`);
  console.error(`Unavailable listings due for a re-check (30+ days): ${due}`);

  // ---- broken-link reports ----
  const linkReports = new Map<string, number>();
  for (const r of rows.filter((x) => x.whereYouResearched === "link-report")) linkReports.set(r.whatYouBought, (linkReports.get(r.whatYouBought) ?? 0) + 1);
  console.error(`\nBroken-link reports: ${linkReports.size} product(s)`);
  if (linkReports.size > 0) {
    const named = await prisma.product.findMany({ where: { slug: { in: [...linkReports.keys()] } }, select: { slug: true, name: true, status: true } });
    const info = new Map(named.map((p) => [p.slug, p]));
    for (const [slug, count] of [...linkReports.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10)) {
      const p = info.get(slug);
      console.error(`  ${String(count).padStart(2)} report(s)  ${(p?.status ?? "missing").padEnd(9)} ${(p?.name ?? slug).slice(0, 70)}`);
    }
  }

  // ---- review reports ----
  const reviewReports = new Map<string, number>();
  for (const r of rows.filter((x) => x.whereYouResearched === "review-report")) reviewReports.set(r.whatYouBought, (reviewReports.get(r.whatYouBought) ?? 0) + 1);
  console.error(`Reported reviews: ${reviewReports.size}`);

  // ---- what to do ----
  console.error("\nThis week:");
  const todo: string[] = [];
  const hideCandidates = [...linkReports.values()].filter((n) => n >= 2).length;
  if (linkReports.size > 0) todo.push(`npm run catalog:link-reports            read the reports; open each Shop link yourself${hideCandidates ? `; ${hideCandidates} product(s) have 2+ reports (--hide-at 2 --apply)` : ""}`);
  if (reviewReports.size > 0) todo.push("npm run catalog:review-reports          read the reported reviews, then --hide <id> --apply for any that break the rules");
  if (due > 0) todo.push("npm run catalog:price-sheet -- --recheck    then check those listings again (they were unavailable a month ago)");
  if (todo.length === 0) todo.push("Nothing waiting. If you have time: npm run catalog:price-sheet to check the next batch of products.");
  for (const line of todo) console.error(`  ${line}`);
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? (error.stack ?? error.message) : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
