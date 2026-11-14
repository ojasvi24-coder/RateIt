import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { getCategoryConfig } from "../lib/matching/categories";
import { mentionCount } from "../lib/ranking/evidence";
import type { CategoryId } from "../lib/types";

/**
 * Prints the evidence cards a person reads to label which of two products better fits a
 * shopper's priorities. Reads the local snapshot (no database access) and builds pairs
 * deterministically: neighbours within a stratified sample of each category, plus pairs spread
 * across the list. Electronics gets two scenarios per pair (the same two priorities in each
 * order) so the labels also test whether changing priorities changes the best product.
 *
 *   npm run ranker:label-cards            prints cards
 * The pair list is written to .cache/snapshot/label-candidates.json.
 */

interface SnapProduct {
  slug: string;
  category: string;
  name: string;
  brand: string;
  priceCents: number | null;
  qualifyingReviewCount: number;
  ratingAverage: number | null;
  evidence: Record<string, Record<string, { n: number; w: number }>>;
}
interface SnapReview {
  slug: string;
  text: string;
  qualityScore: number | null;
  mentions: { attribute: string; polarity: string }[];
}

const snapshot = JSON.parse(readFileSync(path.join(".cache", "snapshot", "catalog-snapshot.json"), "utf8")) as {
  products: SnapProduct[];
  sampleSlugs: string[];
  sampleReviews: SnapReview[];
};
const bySlug = new Map(snapshot.products.map((p) => [p.slug, p]));

function short(name: string): string {
  return name.replace(/\s+/g, " ").slice(0, 58);
}
function excerpt(slug: string, attribute: string, polarity: "positive" | "negative"): string | null {
  const hits = snapshot.sampleReviews
    .filter((r) => r.slug === slug && r.mentions.some((m) => m.attribute === attribute && m.polarity === polarity))
    .sort((a, b) => (b.qualityScore ?? 1) - (a.qualityScore ?? 1));
  return hits[0] ? hits[0].text.replace(/\s+/g, " ").slice(0, 120) : null;
}

interface Candidate {
  scenarioId: string;
  category: string;
  priorities: string[];
  a: string;
  b: string;
}

const candidates: Candidate[] = [];
const byCategory = new Map<string, string[]>();
for (const slug of snapshot.sampleSlugs) {
  const p = bySlug.get(slug);
  if (!p) continue;
  byCategory.set(p.category, [...(byCategory.get(p.category) ?? []), slug].sort());
}

for (const [category, slugs] of byCategory) {
  const attributes = getCategoryConfig(category as CategoryId).priorities.map((p) => p.attribute);
  const pairs: [string, string][] = [];
  for (let i = 0; i + 1 < slugs.length; i += 2) pairs.push([slugs[i], slugs[i + 1]]);
  const half = Math.floor(slugs.length / 2);
  if (slugs.length >= 4) for (let i = 0; i < half; i++) pairs.push([slugs[i], slugs[i + half]]);
  const seen = new Set<string>();
  for (const [a, b] of pairs) {
    const key = [a, b].sort().join("|");
    if (a === b || seen.has(key)) continue;
    seen.add(key);
    const pa = bySlug.get(a)!;
    const pb = bySlug.get(b)!;
    const ranked = attributes
      .map((attribute) => ({ attribute, n: mentionCount(pa.evidence[attribute]) + mentionCount(pb.evidence[attribute]) }))
      .sort((x, y) => y.n - x.n || x.attribute.localeCompare(y.attribute));
    const [first, second] = [ranked[0].attribute, ranked[1].attribute];
    candidates.push({ scenarioId: `${category}-${candidates.length}`, category, priorities: [first, second], a, b });
    if (category === "electronics") candidates.push({ scenarioId: `${category}-${candidates.length}`, category, priorities: [second, first], a, b });
  }
}

writeFileSync(path.join(".cache", "snapshot", "label-candidates.json"), JSON.stringify(candidates, null, 1));

function line(tag: string, p: SnapProduct, priorities: string[]): string {
  const ev = priorities
    .map((attr) => {
      const e = p.evidence[attr];
      return `${attr} +${e?.positive?.n ?? 0}/-${e?.negative?.n ?? 0}/~${e?.mixed?.n ?? 0}`;
    })
    .join("  ");
  const price = p.priceCents != null ? `$${(p.priceCents / 100).toFixed(0)}` : "n/a";
  return `${tag}: ${short(p.name)} | ${price} | rating ${p.ratingAverage ?? "n/a"} | ${p.qualifyingReviewCount} reviews | ${ev}`;
}

const from = Number(process.argv[2] ?? 0);
const to = Number(process.argv[3] ?? candidates.length);
for (const [i, c] of candidates.entries()) {
  if (i < from || i >= to) continue;
  const pa = bySlug.get(c.a)!;
  const pb = bySlug.get(c.b)!;
  const top = c.priorities[0];
  console.log(`\n[${i}] ${c.category}  priorities: ${c.priorities.join(" > ")}`);
  console.log(line("A", pa, c.priorities));
  for (const pol of ["positive", "negative"] as const) {
    const t = excerpt(c.a, top, pol);
    if (t) console.log(`   A ${pol === "positive" ? "+" : "-"} ${t}`);
  }
  console.log(line("B", pb, c.priorities));
  for (const pol of ["positive", "negative"] as const) {
    const t = excerpt(c.b, top, pol);
    if (t) console.log(`   B ${pol === "positive" ? "+" : "-"} ${t}`);
  }
}
console.error(`\n${candidates.length} candidate scenario pairs`);
