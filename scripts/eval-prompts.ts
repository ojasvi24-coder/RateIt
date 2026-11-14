import "dotenv/config";
import { config as loadEnv } from "dotenv";

// GROQ_API_KEY lives in .env.local, which dotenv/config (it reads .env) does not load.
loadEnv({ path: ".env.local" });
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { generateText, Output } from "ai";
import { groq } from "@ai-sdk/groq";
import { prisma } from "../lib/db";
import { getProduct, reviewsForProduct } from "../lib/matching";
import { disallowedReviewIds, buildGroundingContext, buildValidIdSets } from "../lib/assistant/context";
import { buildSummaryInput, runProductSummary } from "../lib/assistant/productSummary";
import { buildComparisonEvidence, generateCompareRecommendation } from "../lib/assistant/compareRecommendation";
import { priorityMatchPrompt, type PromptVersion } from "../lib/assistant/prompts";
import { AssistantResponseSchema } from "../lib/assistant/priorityMatchSchema";
import { customerFacingWhere } from "../lib/matching/eligibility";
import type { PriorityKey } from "../lib/types";

/**
 * Evaluates the previous prompts (v1) and the revised prompts (v2) on the SAME examples, for
 * the three surfaces the app uses: product summary, priority match (/ask) and comparison.
 * Each output is scored with automatic checks (grounding, attribution, brevity, the format
 * the brief asks for) and saved in full so it can also be read by a person. The winner per
 * surface is what lib/assistant/prompts.ts sets as the default.
 *
 *   npm run catalog:eval-prompts
 *
 * Calls the live Groq API (GROQ_API_KEY), spaced out for the free tier's token limit, and
 * reads the real catalog. It writes nothing to the database.
 */

const VERSIONS: PromptVersion[] = ["v1", "v2"];
const PAUSE_MS = 9000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function retry<T>(label: string, fn: () => Promise<T | null>, attempts = 4): Promise<T | null> {
  for (let i = 1; i <= attempts; i++) {
    const out = await fn();
    if (out !== null) return out;
    console.error(`  ${label}: no result (attempt ${i}/${attempts}), waiting before retry`);
    await sleep(22000 * i);
  }
  return null;
}

const wordCount = (t: string) => t.split(/\s+/).filter(Boolean).length;
const ATTRIBUTION = /\b(reviewers?|buyers?|customers?|users?|owners?|shoppers?|one person|some say|people say)\b/i;
const GAP = /(no (reviewer|review)s? (mentions?|covers?|says?|discuss)|not (mentioned|covered)|no evidence|no review mentions|gap|nothing in the reviews|no .{0,30} (reviews?|reviewers?) (mention|cover))/i;

/** Numbers in the answer that appear nowhere in what the model was shown. */
function unsupportedNumbers(answer: string, evidence: string): string[] {
  const evidenceDigits = evidence.replace(/[,$]/g, "");
  const found = answer.match(/\$?\d[\d,]*(?:\.\d+)?/g) ?? [];
  return found.filter((token) => !evidenceDigits.includes(token.replace(/[,$]/g, "")));
}

interface Check {
  name: string;
  pass: boolean;
  detail?: string;
}
interface Scored {
  surface: string;
  example: string;
  version: PromptVersion;
  text: string[];
  checks: Check[];
  score: number;
  failed: boolean;
}

function score(surface: string, example: string, version: PromptVersion, text: string[], checks: Check[], failed = false): Scored {
  const passed = checks.filter((c) => c.pass).length;
  return { surface, example, version, text, checks, score: failed ? 0 : passed / Math.max(1, checks.length), failed };
}

// ---------------------------------------------------------------------------------------
/** A fixed, reproducible sample of visible Electronics: the thinnest qualifying product, then
 * products spread evenly across the slug-ordered list, so the examples are not hand-picked. */
async function sampleSlugs(count: number): Promise<string[]> {
  const rows = await prisma.product.findMany({
    where: { category: "electronics", ...customerFacingWhere() },
    select: { slug: true, qualifyingReviewCount: true },
    orderBy: { slug: "asc" },
  });
  if (rows.length === 0) return [];
  const thinnest = [...rows].sort((a, b) => a.qualifyingReviewCount - b.qualifyingReviewCount || a.slug.localeCompare(b.slug))[0].slug;
  const picked = new Set<string>([thinnest]);
  const step = Math.max(1, Math.floor(rows.length / count));
  for (let i = 0; picked.size < count && i < rows.length; i += step) picked.add(rows[i].slug);
  return [...picked].slice(0, count);
}

async function evalSummaries(): Promise<Scored[]> {
  const prefixes = await sampleSlugs(7);
  const out: Scored[] = [];
  for (const prefix of prefixes) {
    const row = await prisma.product.findFirst({ where: { slug: { startsWith: prefix } }, select: { slug: true } });
    if (!row) continue;
    const product = await getProduct(row.slug);
    if (!product) continue;
    const blocked = await disallowedReviewIds(row.slug);
    const reviews = (await reviewsForProduct(row.slug)).filter((r) => !blocked.has(r.id));
    for (const version of VERSIONS) {
      const input = buildSummaryInput(product, reviews, version);
      const result = await retry(`summary ${prefix} ${version}`, () => runProductSummary(product, reviews, version));
      await sleep(PAUSE_MS);
      if (!result) {
        out.push(score("summary", prefix, version, ["(no result)"], [], true));
        continue;
      }
      const lines = [...result.pros, ...result.cons, ...result.recurringComplaints, ...result.bestFitUseCases];
      const text = [...lines.map((l, i) => `${i < result.pros.length ? "+" : "-"} ${l}`), ...(result.evidenceNote ? [`gap: ${result.evidenceNote}`] : [])];
      const all = lines.join(" ");
      const checks: Check[] = [
        { name: "exactly one strength and one drawback", pass: result.pros.length === 1 && result.cons.length === 1, detail: `${result.pros.length}/${result.cons.length}` },
        { name: "short (under 55 words total)", pass: wordCount(all) <= 55, detail: `${wordCount(all)} words` },
        { name: "opinions attributed to reviewers", pass: lines.length > 0 && lines.every((l) => ATTRIBUTION.test(l)), detail: `${lines.filter((l) => ATTRIBUTION.test(l)).length}/${lines.length}` },
        { name: "no unsupported numbers", pass: unsupportedNumbers(all, input.userMessage).length === 0, detail: unsupportedNumbers(all, input.userMessage).join(",") },
        { name: "cited ids all real", pass: result.supportingReviewIds.length > 0 && result.supportingReviewIds.every((id) => input.validIds.has(id)) },
      ];
      out.push(score("summary", prefix, version, text, checks));
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------
const QUERIES: { q: string; top: RegExp }[] = [
  { q: "I need a laptop with good battery life", top: /battery/i },
  { q: "a charging cable that does not fray or break, durability matters most", top: /durab|fray|break|last|sturdy|hold/i },
  { q: "good screen for watching video, then price", top: /screen|display|video|picture|bright/i },
  { q: "a phone with long battery life that is easy to use", top: /battery/i },
];

async function evalPriorityMatch(): Promise<Scored[]> {
  const out: Scored[] = [];
  const validIds = await buildValidIdSets();
  for (const { q, top } of QUERIES) {
    const context = await buildGroundingContext(q);
    for (const version of VERSIONS) {
      const result = await retry(`priority ${q.slice(0, 20)} ${version}`, async () => {
        try {
          const r = await generateText({
            model: groq("openai/gpt-oss-120b"),
            maxOutputTokens: 900,
            providerOptions: { groq: { reasoningEffort: "low" } },
            system: priorityMatchPrompt(version, context),
            prompt: q,
            output: Output.object({ schema: AssistantResponseSchema }),
          });
          return r.output ?? null;
        } catch (e) {
          console.error("   ", e instanceof Error ? e.message.slice(0, 120) : e);
          return null;
        }
      });
      await sleep(PAUSE_MS);
      if (!result) {
        out.push(score("priorityMatch", q, version, ["(no result)"], [], true));
        continue;
      }
      const lines = [result.bestMatch, result.mostImportantTradeoff, result.alternative].filter((l): l is NonNullable<typeof l> => l !== null);
      const all = lines.map((l) => l.line).join(" ");
      const ids = lines.flatMap((l) => l.supportingReviewIds);
      const checks: Check[] = [
        { name: "gives a best match", pass: result.bestMatch !== null },
        { name: "names the main trade-off", pass: result.mostImportantTradeoff !== null },
        { name: "best match speaks to the top priority", pass: result.bestMatch !== null && top.test(result.bestMatch.line) },
        { name: "opinions attributed to reviewers", pass: lines.length > 0 && lines.every((l) => ATTRIBUTION.test(l.line) || /\$\d/.test(l.line)), detail: `${lines.filter((l) => ATTRIBUTION.test(l.line)).length}/${lines.length}` },
        { name: "short (each line under 32 words)", pass: lines.every((l) => wordCount(l.line) <= 32), detail: lines.map((l) => wordCount(l.line)).join("/") },
        { name: "no unsupported numbers", pass: unsupportedNumbers(all, context).length === 0, detail: unsupportedNumbers(all, context).join(",") },
        { name: "product and review ids real", pass: lines.every((l) => validIds.productSlugs.has(l.productId)) && ids.every((id) => validIds.reviewIds.has(id)) },
      ];
      out.push(score("priorityMatch", q, version, lines.map((l) => `${l.productId.slice(0, 28)}: ${l.line}`), checks));
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------
type Pair = { names: [string, string]; priorities: PriorityKey[] };

/** Like-for-like pairs (same subcategory), one thin-versus-thick pair, and one deliberately
 * cross-type pair, all chosen from the live catalog. */
async function buildPairs(): Promise<Pair[]> {
  const pairs: Pair[] = [];
  const all = await prisma.product.findMany({
    where: { category: "electronics", ...customerFacingWhere() },
    select: { slug: true, subcategory: true, qualifyingReviewCount: true },
    orderBy: { slug: "asc" },
  });
  const thin = all.filter((r) => r.qualifyingReviewCount <= 6);
  const thick = all.filter((r) => r.qualifyingReviewCount >= 20);
  if (thin[0] && thick[0]) pairs.push({ names: [thin[0].slug, thick[0].slug], priorities: ["performance", "durability", "price"] });
  const a1 = all.find((r) => r.subcategory);
  const b1 = a1 ? all.find((r) => r.subcategory && r.subcategory !== a1.subcategory) : undefined;
  if (a1 && b1) pairs.push({ names: [a1.slug, b1.slug], priorities: ["performance", "durability", "price"] });
  const rows = await prisma.product.findMany({
    where: { category: "electronics", ...customerFacingWhere(), subcategory: { not: null }, qualifyingReviewCount: { gte: 8 } },
    select: { slug: true, subcategory: true },
    orderBy: { slug: "asc" },
  });
  const bySub = new Map<string, string[]>();
  for (const r of rows) bySub.set(r.subcategory as string, [...(bySub.get(r.subcategory as string) ?? []), r.slug]);
  const groups = [...bySub.entries()].filter(([, slugs]) => slugs.length >= 2).sort((a, b) => b[1].length - a[1].length).slice(0, 4);
  for (const [, slugs] of groups) pairs.push({ names: [slugs[0], slugs[1]], priorities: ["performance", "durability", "price"] });
  return pairs;
}

async function evalComparisons(): Promise<Scored[]> {
  const out: Scored[] = [];
  for (const pair of await buildPairs()) {
    const slugs: string[] = [];
    for (const prefix of pair.names) {
      const row = await prisma.product.findFirst({ where: { slug: { startsWith: prefix } }, select: { slug: true } });
      if (row) slugs.push(row.slug);
    }
    if (slugs.length < 2) continue;
    const evidence = await buildComparisonEvidence(slugs, pair.priorities);
    const wantsGap = /no review mentions it/.test(evidence.evidenceText);
    const label = slugs.map((n) => n.split("-").slice(0, 3).join("-")).join(" vs ") + ` [${pair.priorities.join(",")}]`;
    for (const version of VERSIONS) {
      const outcome = await retry(`compare ${label} ${version}`, async () => {
        const o = await generateCompareRecommendation(slugs, pair.priorities, { promptVersion: version });
        return o.ok ? o : null;
      });
      await sleep(PAUSE_MS);
      if (!outcome || !outcome.ok) {
        out.push(score("comparison", label, version, ["(no result)"], [], true));
        continue;
      }
      const r = outcome.result;
      const lines = [r.bestMatch, r.mostImportantTradeoff, r.alternative].filter((l): l is NonNullable<typeof l> => l !== null);
      const texts = [...lines.map((l) => l.line), ...(r.whenItDepends ? [r.whenItDepends] : []), ...r.evidenceGaps];
      const all = texts.join(" ");
      const checks: Check[] = [
        { name: "names a better fit", pass: r.bestMatch !== null },
        { name: "gives a reason to pick the OTHER product (or says what it depends on)", pass: (r.alternative !== null && r.alternative.product.id !== r.bestMatch?.product.id) || r.whenItDepends !== null },
        { name: "calls out evidence gaps when the data has them", pass: !wantsGap || r.evidenceGaps.length > 0 || GAP.test(all) },
        { name: "opinions attributed to reviewers", pass: lines.length > 0 && lines.every((l) => ATTRIBUTION.test(l.line)), detail: `${lines.filter((l) => ATTRIBUTION.test(l.line)).length}/${lines.length}` },
        { name: "short (under 110 words, each line under 32)", pass: wordCount(all) <= 110 && lines.every((l) => wordCount(l.line) <= 32), detail: `${wordCount(all)} words` },
        { name: "no unsupported numbers", pass: unsupportedNumbers(all, evidence.evidenceText).length === 0, detail: unsupportedNumbers(all, evidence.evidenceText).join(",") },
      ];
      out.push(
        score(
          "comparison",
          label,
          version,
          [
            ...lines.map((l) => `${l === r.bestMatch ? "BEST" : l === r.alternative ? "OTHER" : "TRADEOFF"} ${l.product.id.slice(0, 22)}: ${l.line}`),
            ...(r.whenItDepends ? [`DEPENDS: ${r.whenItDepends}`] : []),
            ...r.evidenceGaps.map((g) => `GAP: ${g}`),
          ],
          checks,
        ),
      );
    }
  }
  return out;
}

async function main(): Promise<void> {
  if (!process.env.GROQ_API_KEY) throw new Error("GROQ_API_KEY is not set.");
  const surfaces = process.argv.includes("--surface") ? [process.argv[process.argv.indexOf("--surface") + 1]] : ["summary", "priorityMatch", "comparison"];
  const all: Scored[] = [];
  if (surfaces.includes("summary")) all.push(...(await evalSummaries()));
  if (surfaces.includes("priorityMatch")) all.push(...(await evalPriorityMatch()));
  if (surfaces.includes("comparison")) all.push(...(await evalComparisons()));

  console.log("\n=== Mean automatic score per surface and prompt version (higher is better) ===");
  const summary: Record<string, Record<string, string>> = {};
  for (const surface of ["summary", "priorityMatch", "comparison"]) {
    for (const version of VERSIONS) {
      const rows = all.filter((s) => s.surface === surface && s.version === version);
      if (rows.length === 0) continue;
      const mean = rows.reduce((n, r) => n + r.score, 0) / rows.length;
      summary[surface] = { ...summary[surface], [version]: `${(mean * 100).toFixed(0)}% (${rows.length} examples, ${rows.filter((r) => r.failed).length} failed)` };
    }
  }
  console.table(summary);

  console.log("\n=== Failed checks by version ===");
  for (const version of VERSIONS) {
    const counts: Record<string, number> = {};
    for (const s of all.filter((x) => x.version === version)) for (const c of s.checks) if (!c.pass) counts[`${s.surface}: ${c.name}`] = (counts[`${s.surface}: ${c.name}`] ?? 0) + 1;
    console.log(version, counts);
  }

  mkdirSync(path.join(".cache", "audit"), { recursive: true });
  const file = path.join(".cache", "audit", `prompt-eval-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  writeFileSync(file, JSON.stringify(all, null, 2));
  console.log(`\nFull outputs saved to ${file}`);
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? (error.stack ?? error.message) : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
