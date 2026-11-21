import "dotenv/config";
import { config as loadEnv } from "dotenv";

loadEnv({ path: ".env.local" });
import { readFileSync } from "node:fs";
import { prisma } from "../lib/db";
import { invalidateCategoryIndex } from "../lib/catalog/categoryIndex";
import { parseCsv } from "../lib/catalog/csv";
import { DEFAULT_OPTIONS, decideActions, parseNote, type Action, type CheckRow, type PriorCheck } from "../lib/catalog/listingChecks";

/**
 * Applies the results of checking Amazon listings (made by you, or by a browser assistant in your
 * own browser) to the catalog. Results are the CSV the assistant returns: n,price,note. Each n is a
 * row number in the price sheet (`npm run catalog:price-sheet`), which is how it is matched back
 * to a product, so do not regenerate the sheet between checking and applying.
 *
 *   npm run catalog:apply-checks -- --results .cache/results.csv           show what would happen
 *   npm run catalog:apply-checks -- --results .cache/results.csv --apply   do it
 *
 * Options: --sheet <file> (default .cache/price-sheet.csv), --hide-mismatch (also hide products whose
 * page shows a different product), --max-change 0.4 (price jumps above this are held for you).
 *
 * The policy, in plain words (see lib/catalog/listingChecks.ts):
 *   ok            save the price, unless it moved by more than 40% (then it is held for you)
 *   not_found     hide the product: its Shop link is broken
 *   unavailable   keep it; hide it only if it was already unavailable a month or more ago
 *   title_mismatch  keep and record it; hide only with --hide-mismatch
 * Every check is recorded with its date (in the feedback table, so no migration) so the next run can
 * compare. Hidden products can be restored by setting status back to "published".
 */

const KIND = "listing-check";

function argValue(flag: string): string | undefined {
  const i = process.argv.indexOf(flag);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main(): Promise<void> {
  const apply = process.argv.includes("--apply");
  const resultsFile = argValue("--results");
  if (!resultsFile) {
    console.error("Usage: npm run catalog:apply-checks -- --results <file.csv> [--sheet <price-sheet.csv>] [--apply]");
    process.exitCode = 1;
    return;
  }
  const sheetFile = argValue("--sheet") ?? ".cache/price-sheet.csv";
  const maxChange = argValue("--max-change") ? Number(argValue("--max-change")) : DEFAULT_OPTIONS.maxChange;
  const today = new Date().toISOString().slice(0, 10);

  const [sheetHeader, ...sheetRows] = parseCsv(readFileSync(sheetFile, "utf8"));
  const slugCol = sheetHeader.indexOf("slug");
  const [header, ...resultRows] = parseCsv(readFileSync(resultsFile, "utf8"));
  const [nCol, priceCol, noteCol] = ["n", "price", "note"].map((c) => header.indexOf(c));
  if (slugCol < 0 || nCol < 0 || noteCol < 0) throw new Error("The sheet needs a slug column and the results need n, price and note columns.");

  const rows: CheckRow[] = [];
  for (const r of resultRows) {
    const n = Number(r[nCol]);
    const slug = sheetRows[n - 1]?.[slugCol];
    if (!slug) {
      console.error(`  skip row n=${r[nCol]}: no such row in the sheet`);
      continue;
    }
    const priceText = (r[priceCol] ?? "").trim();
    rows.push({ slug, price: priceText && Number.isFinite(Number(priceText)) ? Number(priceText) : null, note: parseNote(r[noteCol] ?? "").note });
  }

  const products = await prisma.product.findMany({
    where: { slug: { in: rows.map((r) => r.slug) } },
    select: { slug: true, name: true, category: true, status: true, priceAmountCents: true, priceText: true },
  });
  const bySlug = new Map(products.map((p) => [p.slug, p]));
  const active = rows.filter((r) => bySlug.get(r.slug)?.status === "published");
  const alreadyHidden = rows.length - active.length;

  const prior = await prisma.feedbackSubmission.findMany({
    where: { whereYouResearched: KIND, whatYouBought: { in: active.map((r) => r.slug) } },
    select: { whatYouBought: true, whatWasConfusing: true },
  });
  const history: Record<string, PriorCheck[]> = {};
  for (const p of prior) {
    const [noteRaw, date] = p.whatWasConfusing.split("|");
    (history[p.whatYouBought] ??= []).push({ note: parseNote(noteRaw).note, date: date ?? "" });
  }

  const current = Object.fromEntries(
    products.map((p) => [p.slug, { priceCents: p.priceAmountCents, handChecked: (p.priceText ?? "").startsWith("Price checked on Amazon") }]),
  );
  const actions: Action[] = decideActions(active, current, history, { ...DEFAULT_OPTIONS, today, maxChange, hideMismatch: process.argv.includes("--hide-mismatch") });

  const name = (slug: string) => (bySlug.get(slug)?.name ?? slug).slice(0, 60);
  const money = (c: number | null) => (c === null ? "none" : `$${(c / 100).toFixed(2)}`);
  const groups: Record<string, string[]> = { "Save price": [], "Hold for you": [], "Hide": [], "Keep and record": [] };
  for (const a of actions) {
    if (a.kind === "set_price") groups["Save price"].push(`${name(a.slug)}: ${money(a.fromCents)} -> ${money(a.cents)}`);
    else if (a.kind === "hold_price") groups["Hold for you"].push(`${name(a.slug)}: ${money(a.fromCents)} -> ${money(a.cents)} (${a.reason})`);
    else if (a.kind === "hide") groups["Hide"].push(`${name(a.slug)} (${a.reason})`);
    else groups["Keep and record"].push(`${name(a.slug)}: ${a.reason}`);
  }
  console.error(`${rows.length} results, ${alreadyHidden} for products already hidden (skipped), ${active.length} to consider.\n`);
  for (const [title, lines] of Object.entries(groups)) {
    console.error(`${title} (${lines.length})`);
    for (const l of lines) console.error(`  - ${l}`);
  }
  if (!apply) {
    console.error("\nDry run. Add --apply to do it.");
    return;
  }

  const touched = new Set<string>();
  for (const a of actions) {
    if (a.kind === "set_price") {
      await prisma.product.update({
        where: { slug: a.slug },
        data: { priceAmountCents: a.cents, priceCurrency: "USD", priceText: `Price checked on Amazon by hand (${today})`, priceObservedAt: new Date() },
      });
      touched.add(bySlug.get(a.slug)!.category);
    }
  }
  const toHide = actions.filter((a) => a.kind === "hide").map((a) => a.slug);
  if (toHide.length > 0) {
    await prisma.product.updateMany({ where: { slug: { in: toHide } }, data: { status: "hidden" } });
    for (const slug of toHide) touched.add(bySlug.get(slug)!.category);
  }
  await prisma.feedbackSubmission.createMany({
    data: active.map((r) => ({ whatYouBought: r.slug, whereYouResearched: KIND, whatWasConfusing: `${r.note}|${today}` })),
  });
  for (const category of touched) invalidateCategoryIndex(category);
  console.error(`\nDone: ${actions.filter((a) => a.kind === "set_price").length} price(s) saved, ${toHide.length} product(s) hidden, ${active.length} check(s) recorded. Restart a running server to refresh its in-memory category index.`);
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? (error.stack ?? error.message) : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
