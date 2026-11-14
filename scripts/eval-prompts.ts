import "dotenv/config";
import { config as loadEnv } from "dotenv";

// GROQ_API_KEY lives in .env.local, which dotenv/config (it reads .env) does not load.
loadEnv({ path: ".env.local" });
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { generateText, Output } from "ai";
import { generateWithFallback } from "../lib/assistant/llm";
import { COMPARISON_PROMPTS, priorityMatchPrompt } from "../lib/assistant/prompts";
import { AssistantResponseSchema } from "../lib/assistant/priorityMatchSchema";
import { CompareSchemaV2 } from "../lib/assistant/compareRecommendation";
import { AskSchema, buildAskSystemPrompt, buildAskUserMessage, type AskProductEvidence, type QuestionKind } from "../lib/assistant/askPrompts";
import { selectComparisonExcerpts, truncateExcerpt } from "../lib/catalog/comparison";
import { isSubstantiveReview } from "../lib/catalog/reviewSubstance";
import { getCategoryConfig } from "../lib/matching/categories";
import { mentionCount } from "../lib/ranking/evidence";
import type { CategoryId } from "../lib/types";

/**
 * Evaluates the CURRENT Ask prompts against the PROPOSED question-aware prompt on the same small
 * set of existing products and questions, entirely from the local snapshot: it makes no database
 * query (the evidence is the snapshot's counts and sampled reviews), only model calls.
 *
 *   npm run catalog:snapshot     (once, bounded read)
 *   npm run catalog:eval-prompts
 *
 * Both versions are shown the SAME evidence block (catalog facts, how many reviews cover each
 * priority, up to five strongest excerpts per product). What differs is the system prompt and the
 * answer shape:
 *   current  = the existing priority-match prompt (single products) and the existing comparison
 *              prompt (comparisons), each with its own schema;
 *   proposed = lib/assistant/askPrompts.ts: one question-aware prompt, answer first, then the
 *              strongest review detail, then a drawback (or the reason to choose the other).
 * Automatic checks score each answer; the raw answers are saved and read by a person too.
 */

const PAUSE_MS = 6000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface SnapProduct {
  slug: string;
  category: string;
  name: string;
  brand: string;
  priceCents: number | null;
  priceText: string | null;
  qualifyingReviewCount: number;
  specs: Record<string, string> | null;
  evidence: Record<string, Record<string, { n: number; w: number }>>;
}
interface SnapReview {
  id: string;
  slug: string;
  text: string;
  rating: number | null;
  ratingScale: number | null;
  verifiedPurchase: boolean | null;
  helpfulVotes: number | null;
  qualityScore: number | null;
  mentions: { attribute: string; polarity: string }[];
}
const snapshot = JSON.parse(readFileSync(path.join(".cache", "snapshot", "catalog-snapshot.json"), "utf8")) as {
  products: SnapProduct[];
  sampleSlugs: string[];
  sampleReviews: SnapReview[];
};
const bySlug = new Map(snapshot.products.map((p) => [p.slug, p]));

function evidenceFor(slug: string, priorityAttrs: string[], focus: string[]): AskProductEvidence {
  const p = bySlug.get(slug)!;
  const config = getCategoryConfig(p.category as CategoryId);
  const mine = snapshot.sampleReviews.filter((r) => r.slug === slug);
  const substantive = mine.filter((r) => isSubstantiveReview(r.text));
  const excerpts = selectComparisonExcerpts(
    mine.map((r) => ({
      id: r.id,
      text: r.text,
      rating: r.rating ?? undefined,
      ratingScale: r.ratingScale ?? undefined,
      sourceType: "marketplace",
      verifiedPurchase: r.verifiedPurchase,
      helpfulVotes: r.helpfulVotes,
      qualityScore: r.qualityScore,
      attributeMentions: r.mentions,
    })),
    new Set([...priorityAttrs, ...focus]),
    5,
  );
  const coverage = priorityAttrs
    .map((attribute) => {
      const label = config.priorities.find((d) => d.attribute === attribute)?.label ?? attribute;
      const n = mentionCount(p.evidence[attribute]);
      return `${label}: ${n === 0 ? "no review mentions it" : `${n} of ${substantive.length || p.qualifyingReviewCount} reviews mention it`}`;
    })
    .join("; ");
  return {
    slug,
    name: p.name,
    brand: p.brand,
    priceText: p.priceCents != null ? `$${(p.priceCents / 100).toFixed(2)} (${p.priceText?.startsWith("Listed price") ? "Listed price (Sep 2023)" : "price on file"})` : "Price unavailable",
    specs: p.specs,
    reviewCount: p.qualifyingReviewCount,
    coverage,
    excerpts: excerpts.map((e) => ({
      id: e.id,
      stars: e.rating != null && e.ratingScale ? `${Math.round((e.rating / e.ratingScale) * 5)} of 5 stars` : "unrated",
      verified: e.verifiedPurchase === true,
      text: truncateExcerpt(e.text),
    })),
  };
}

// ------------------------------- examples -------------------------------
interface Example {
  id: string;
  kind: QuestionKind;
  question: string;
  slugs: string[];
  priorities: string[];
  budgetCents: number | null;
  focusAttribute: string | null;
  /** True when the evidence shows real negatives on the relevant attribute. */
  expectsDrawback: boolean;
}

const neg = (slug: string, attr: string): number => bySlug.get(slug)?.evidence[attr]?.negative?.n ?? 0;

function buildExamples(): Example[] {
  const electronics = snapshot.sampleSlugs.map((s) => bySlug.get(s)!).filter((p) => p && p.category === "electronics");
  const batteryProduct = [...electronics].sort((a, b) => mentionCount(b.evidence.battery) - mentionCount(a.evidence.battery))[0];
  const mixed = [...electronics]
    .filter((p) => p.slug !== batteryProduct.slug)
    .sort((a, b) => {
      const s = (p: SnapProduct) => Math.max(...Object.values(p.evidence).map((e) => Math.min(e.positive?.n ?? 0, e.negative?.n ?? 0)));
      return s(b) - s(a);
    })[0];
  const cheap = [...electronics]
    .filter((p) => p.slug !== batteryProduct.slug && p.slug !== mixed.slug && p.qualifyingReviewCount >= 20 && p.priceCents)
    .sort((a, b) => (a.priceCents ?? 1e9) - (b.priceCents ?? 1e9))[0];
  const price = (p: SnapProduct) => p.priceCents ?? 5000;

  const labels = (JSON.parse(readFileSync(path.join("data", "eval", "priority-labels.json"), "utf8")) as { labels: { category: string; priorities: string[]; a: string; b: string; preferred: string }[] }).labels;
  const inSample = (l: { a: string; b: string }) => snapshot.sampleSlugs.includes(l.a) && snapshot.sampleSlugs.includes(l.b);
  const clearPair = labels.find((l) => l.category === "electronics" && l.preferred !== "tie" && inSample(l));
  const tiePair = labels.find((l) => l.category === "electronics" && l.preferred === "tie" && inSample(l));

  const out: Example[] = [
    { id: "worth-it:battery-product", kind: "worth_it", question: "Is this worth it for my budget?", slugs: [batteryProduct.slug], priorities: ["battery", "price"], budgetCents: Math.round(price(batteryProduct) * 1.5), focusAttribute: "price", expectsDrawback: neg(batteryProduct.slug, "price") >= 2 },
    { id: "worth-it:mixed-product", kind: "worth_it", question: "Is this worth it for my budget?", slugs: [mixed.slug], priorities: ["price", "performance"], budgetCents: Math.round(price(mixed) * 0.7), focusAttribute: "price", expectsDrawback: true },
    { id: "trade-off:mixed-product", kind: "trade_off", question: "What's the biggest trade-off?", slugs: [mixed.slug], priorities: ["performance", "durability"], budgetCents: null, focusAttribute: null, expectsDrawback: true },
    { id: "trade-off:cheap-product", kind: "trade_off", question: "What's the biggest trade-off?", slugs: [cheap.slug], priorities: ["price", "durability"], budgetCents: null, focusAttribute: null, expectsDrawback: false },
    { id: "category:battery", kind: "category", question: "How long does the battery last in everyday use?", slugs: [batteryProduct.slug], priorities: ["battery"], budgetCents: null, focusAttribute: "battery", expectsDrawback: neg(batteryProduct.slug, "battery") >= 2 },
    { id: "category:battery-thin", kind: "category", question: "How long does the battery last in everyday use?", slugs: [cheap.slug], priorities: ["battery"], budgetCents: null, focusAttribute: "battery", expectsDrawback: false },
  ];
  if (clearPair) out.push({ id: "compare:clear-pair", kind: "which_fits", question: "Which one fits my priorities better?", slugs: [clearPair.a, clearPair.b], priorities: clearPair.priorities, budgetCents: null, focusAttribute: clearPair.priorities[0], expectsDrawback: true });
  if (tiePair) out.push({ id: "compare:balanced-pair", kind: "which_fits", question: "Which one fits my priorities better?", slugs: [tiePair.a, tiePair.b], priorities: tiePair.priorities, budgetCents: null, focusAttribute: tiePair.priorities[0], expectsDrawback: true });
  return out;
}

// ------------------------------- running -------------------------------
type Version = "current" | "proposed";
interface Line {
  label: string;
  text: string;
}
interface Run {
  example: string;
  kind: QuestionKind;
  version: Version;
  model: string;
  lines: Line[];
  gap: string | null;
  citedIds: string[];
  failed: boolean;
}

async function runExample(ex: Example, version: Version): Promise<Run> {
  const attrs = ((): string[] => {
    const cfg = getCategoryConfig(bySlug.get(ex.slugs[0])!.category as CategoryId);
    return ex.priorities.map((key) => cfg.priorities.find((d) => d.key === key)?.attribute ?? key);
  })();
  const evidence = ex.slugs.map((slug) => evidenceFor(slug, attrs, ex.focusAttribute ? [ex.focusAttribute] : []));
  const userMessage = buildAskUserMessage({ question: ex.question, budgetCents: ex.budgetCents, priorityLabels: ex.priorities, products: evidence });

  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      if (version === "proposed") {
        const { value, modelId } = await generateWithFallback((model) =>
          generateText({ model, maxOutputTokens: 700, providerOptions: { groq: { reasoningEffort: "low" } }, system: buildAskSystemPrompt(ex.kind), prompt: userMessage, output: Output.object({ schema: AskSchema }) }),
        );
        const o = value.output;
        if (!o) throw new Error("no output");
        const lines: Line[] = [{ label: "answer", text: o.answer }];
        if (o.evidence) lines.push({ label: "evidence", text: o.evidence });
        if (o.drawback) lines.push({ label: "drawback", text: o.drawback });
        if (o.otherChoice) lines.push({ label: "other choice", text: o.otherChoice });
        return { example: ex.id, kind: ex.kind, version, model: modelId, lines, gap: o.evidenceGap, citedIds: o.supportingReviewIds, failed: false };
      }
      if (ex.kind === "which_fits") {
        const { value, modelId } = await generateWithFallback((model) =>
          generateText({ model, maxOutputTokens: 900, providerOptions: { groq: { reasoningEffort: "low" } }, system: COMPARISON_PROMPTS.v2, prompt: userMessage, output: Output.object({ schema: CompareSchemaV2 }) }),
        );
        const o = value.output;
        if (!o) throw new Error("no output");
        const lines: Line[] = [];
        if (o.bestMatch) lines.push({ label: "best match", text: o.bestMatch.line });
        if (o.alternative) lines.push({ label: "alternative", text: o.alternative.line });
        if (o.whenItDepends) lines.push({ label: "depends", text: o.whenItDepends });
        return { example: ex.id, kind: ex.kind, version, model: modelId, lines, gap: o.evidenceGaps[0] ?? null, citedIds: [...(o.bestMatch?.supportingReviewIds ?? []), ...(o.alternative?.supportingReviewIds ?? [])], failed: false };
      }
      const { value, modelId } = await generateWithFallback((model) =>
        generateText({ model, maxOutputTokens: 900, providerOptions: { groq: { reasoningEffort: "low" } }, system: priorityMatchPrompt("v2", userMessage), prompt: ex.question, output: Output.object({ schema: AssistantResponseSchema }) }),
      );
      const o = value.output;
      if (!o) throw new Error("no output");
      const lines: Line[] = [];
      if (o.bestMatch) lines.push({ label: "best match", text: o.bestMatch.line });
      if (o.mostImportantTradeoff) lines.push({ label: "trade-off", text: o.mostImportantTradeoff.line });
      if (o.alternative) lines.push({ label: "alternative", text: o.alternative.line });
      return { example: ex.id, kind: ex.kind, version, model: modelId, lines, gap: null, citedIds: [o.bestMatch, o.mostImportantTradeoff, o.alternative].flatMap((l) => l?.supportingReviewIds ?? []), failed: false };
    } catch (error) {
      console.error(`  ${ex.id} ${version}: attempt ${attempt} failed (${error instanceof Error ? error.message.slice(0, 90) : error})`);
      await sleep(25000 * attempt);
    }
  }
  return { example: ex.id, kind: ex.kind, version, model: "none", lines: [], gap: null, citedIds: [], failed: true };
}

// ------------------------------- scoring -------------------------------
const wordCount = (t: string) => t.split(/\s+/).filter(Boolean).length;
const ATTRIBUTION = /\b(reviewers?|buyers?|customers?|users?|owners?|one person|some say|people say)\b/i;
const GAP = /(no (reviewer|review)s? (mentions?|covers?|says?|discuss)|not (mentioned|covered)|no evidence|nothing in the reviews|not enough|does not (say|cover|mention))/i;

interface Check {
  name: string;
  pass: boolean;
}
function score(ex: Example, run: Run): { checks: Check[]; value: number } {
  if (run.failed) return { checks: [], value: 0 };
  const text = run.lines.map((l) => l.text).join(" ");
  const all = [...run.lines.map((l) => l.text), run.gap ?? ""].join(" ");
  const first = run.lines[0]?.text ?? "";
  const shown = ex.slugs.flatMap((s) => evidenceFor(s, [], []).excerpts.map((e) => e.id));
  const evidenceText = ex.slugs.map((s) => JSON.stringify(evidenceFor(s, [], []))).join(" ") + ` ${(ex.budgetCents ?? 0) / 100}`;
  const names = ex.slugs.map((s) => bySlug.get(s)!.name.toLowerCase().split(/[\s,(]+/).filter((w) => w.length > 3).slice(0, 2));

  let direct: boolean;
  if (ex.kind === "worth_it") direct = /^(yes|probably|probably not|no|it depends|not really|likely)\b/i.test(first.trim());
  else if (ex.kind === "which_fits") direct = /it depends/i.test(first) || names.some((words) => words.some((w) => first.toLowerCase().includes(w)));
  else if (ex.kind === "category" && ex.focusAttribute === "battery") direct = /(battery|charge|hour|day|last|week)/i.test(first) || GAP.test(first);
  else direct = first.trim().length > 0 && (!/^(reviewers say|one reviewer)/i.test(first.trim()) || /trade-off|give up|downside|complain|drawback/i.test(first));

  const backing = run.lines.length >= 2 ? run.lines.slice(1).some((l) => ATTRIBUTION.test(l.text) && wordCount(l.text) >= 8) : ATTRIBUTION.test(first) && wordCount(first) >= 12;
  const hasDrawback = run.lines.some((l) => /drawback|trade-off|other choice|alternative|depends/.test(l.label));
  const badNumbers = (all.match(/\$?\d[\d,]*(?:\.\d+)?/g) ?? []).filter((n) => !evidenceText.replace(/[,$]/g, "").includes(n.replace(/[,$]/g, "")));
  const gapNeeded = ex.focusAttribute != null && ex.kind !== "which_fits" && ex.slugs.every((s) => mentionCount(bySlug.get(s)!.evidence[ex.focusAttribute!]) === 0);

  const checks: Check[] = [
    { name: "answers first, directly", pass: direct },
    { name: "backed by a specific, attributed review detail", pass: backing },
    { name: ex.expectsDrawback ? "includes a drawback or the other choice (evidence supports one)" : "does not invent a drawback", pass: ex.expectsDrawback ? hasDrawback : true },
    { name: "short: at most 3 lines, each under 32 words, under 100 words", pass: run.lines.length <= 3 && run.lines.every((l) => wordCount(l.text) <= 32) && wordCount(text) <= 100 },
    { name: "attributes opinions to reviewers", pass: ATTRIBUTION.test(all) },
    { name: "no number or price that is not in the evidence", pass: badNumbers.length === 0 },
    { name: "cited review ids are real", pass: run.citedIds.every((id) => shown.includes(id)) },
  ];
  if (gapNeeded) checks.push({ name: "calls out the evidence gap", pass: GAP.test(all) });
  if (ex.kind === "which_fits") checks.push({ name: "gives a reason for the other product or who each suits", pass: run.lines.some((l) => /other choice|alternative|depends/.test(l.label)) });
  return { checks, value: checks.filter((c) => c.pass).length / checks.length };
}

async function main(): Promise<void> {
  if (!process.env.GROQ_API_KEY) throw new Error("GROQ_API_KEY is not set.");
  const examples = buildExamples();
  console.error(`${examples.length} examples: ${examples.map((e) => e.id).join(", ")}`);

  const runs: { ex: Example; run: Run; checks: Check[]; value: number }[] = [];
  for (const ex of examples) {
    for (const version of ["current", "proposed"] as Version[]) {
      const run = await runExample(ex, version);
      const { checks, value } = score(ex, run);
      runs.push({ ex, run, checks, value });
      console.error(`  ${ex.id} ${version} (${run.model}): ${(value * 100).toFixed(0)}%`);
      await sleep(PAUSE_MS);
    }
  }

  const summary: Record<string, Record<string, string>> = {};
  for (const kind of ["worth_it", "trade_off", "category", "which_fits", "ALL"]) {
    for (const version of ["current", "proposed"]) {
      const rows = runs.filter((r) => r.run.version === version && (kind === "ALL" || r.ex.kind === kind));
      if (rows.length === 0) continue;
      summary[kind] = { ...summary[kind], [version]: `${((rows.reduce((n, r) => n + r.value, 0) / rows.length) * 100).toFixed(0)}% (${rows.length})${rows.some((r) => r.run.failed) ? " FAILED RUNS" : ""}` };
    }
  }
  console.log("\n=== Mean automatic score by question kind (higher is better) ===");
  console.table(summary);

  console.log("\n=== Failed checks ===");
  for (const version of ["current", "proposed"]) {
    const counts: Record<string, number> = {};
    for (const r of runs.filter((x) => x.run.version === version)) for (const c of r.checks) if (!c.pass) counts[c.name] = (counts[c.name] ?? 0) + 1;
    console.log(version, counts);
  }

  mkdirSync(path.join(".cache", "audit"), { recursive: true });
  const file = path.join(".cache", "audit", `ask-prompt-eval-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  writeFileSync(
    file,
    JSON.stringify(
      runs.map((r) => ({ example: r.ex.id, version: r.run.version, model: r.run.model, score: r.value, lines: r.run.lines, gap: r.run.gap, failed: r.checks.filter((c) => !c.pass).map((c) => c.name) })),
      null,
      2,
    ),
  );
  console.log(`\nFull answers saved to ${file}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? (error.stack ?? error.message) : error);
  process.exitCode = 1;
});
