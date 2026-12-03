/* eslint-disable @next/next/no-img-element */
"use client";

import Link from "next/link";
import { useState } from "react";
import { EmptyState } from "@/components/EmptyState";
import { Glow, StarBlob } from "@/components/design/Glow";
import { Star } from "@/components/design/Star";
import { ResultCard } from "./ResultCard";
import { CompareBar } from "./CompareBar";
import { TINTS } from "./categoryArt";
import { BUDGETS, type BudgetKey, type CatalogRow, type RankerName, type ResultRow } from "./types";
import type { CategoryId } from "@/lib/types";

const PAGE_SIZE = 20;

type SortKey = "match" | "rating";
type ShowKey = "all" | "good_fit";

export function ResultsScreen({
  category,
  listTitle,
  askedPills,
  priorityLabels,
  attributeLabels,
  priorityQuery,
  results,
  catalog,
  ranker,
  budget,
  error,
  onEdit,
  onBudget,
}: {
  category: CategoryId;
  listTitle: string;
  askedPills: string[];
  /** Labels of the priorities the ranking used, first is the one the shopper picked first. */
  priorityLabels: string[];
  /** Review attribute key to the category's own label, for naming the common trade-off. */
  attributeLabels: Record<string, string>;
  priorityQuery: string;
  results: ResultRow[];
  catalog: CatalogRow[];
  ranker: RankerName | null;
  budget: BudgetKey;
  error: string | null;
  onEdit: () => void;
  onBudget: (b: BudgetKey) => void;
}) {
  const [sort, setSort] = useState<SortKey>("match");
  const [show, setShow] = useState<ShowKey>("all");
  const [shown, setShown] = useState(PAGE_SIZE);

  const byId = new Map(catalog.map((r) => [r.product.id, r]));
  const rows = results
    .map((row) => {
      const match = byId.get(row.productId);
      return match ? { ...row, ...match } : null;
    })
    .filter((r): r is NonNullable<typeof r> => r !== null)
    .filter((r) => show === "all" || r.insight.overallFitLabel === "good_fit")
    .sort((a, b) => (sort === "rating" ? (b.rating.average ?? -1) - (a.rating.average ?? -1) : b.insight.score - a.insight.score));

  // The trade-off reviewers raise most often among the top results, counted from the ranker's own
  // explanations. "Not stated" when none of them carries one.
  const tradeCounts = new Map<string, number>();
  for (const row of rows.slice(0, PAGE_SIZE)) {
    for (const e of row.explanations) if (e.kind === "tradeoff") tradeCounts.set(e.attribute, (tradeCounts.get(e.attribute) ?? 0) + 1);
  }
  const topTrade = [...tradeCounts.entries()].sort((a, b) => b[1] - a[1])[0];
  const topTradeLabel = topTrade ? (attributeLabels[topTrade[0]] ?? topTrade[0].replace(/_/g, " ")) : null;

  return (
    <div className="relative">
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-[1400px] overflow-hidden">
        <Glow color="lemon" className="-left-40 top-10 w-[420px] h-[420px]" />
      </div>

      {/* What you asked: a short band, not a full hero */}
      <section className="relative max-w-[1280px] mx-auto px-4 sm:px-8 pt-1" aria-labelledby="results-heading">
        <div className="glass relative overflow-hidden rounded-[32px] bg-white/40 min-h-[180px]">
          <div aria-hidden="true" className="hidden md:block pointer-events-none absolute right-0 top-0 bottom-0 w-[420px]">
            <div
              className="absolute right-10 -top-10 w-[360px] h-[360px] rounded-full blur-[30px]"
              style={{ background: "radial-gradient(circle, rgba(255,196,168,.85) 0%, rgba(203,190,255,.6) 40%, rgba(203,190,255,0) 70%)" }}
            />
            <img src="/brand/persona.webp" alt="" className="absolute right-[70px] top-3 w-[190px] h-[250px] object-cover object-top" />
          </div>
          <div className="relative px-5 sm:px-8 pt-5 pb-5 max-w-[820px] flex flex-col gap-3">
            <div className="flex flex-wrap gap-1.5 items-center">
              <span className="mono text-[11px] mr-1">You asked</span>
              {askedPills.map((p) => (
                <span key={p} className="rounded-full px-3 py-[5px] text-xs bg-white/60">
                  {p}
                </span>
              ))}
              <button type="button" onClick={onEdit} className="min-h-8 px-1 text-xs underline underline-offset-[3px]">
                Edit
              </button>
            </div>
            <h1 id="results-heading" className="m-0 text-[clamp(26px,2.8vw,34px)] font-extralight leading-[1.08] tracking-[-0.02em]">
              Here&rsquo;s what reviewers said about what you care about.
            </h1>
            <div className="flex flex-wrap gap-3 mt-1.5">
              <div className="flex-[0_1_280px] rounded-[22px] bg-white/60 border border-white/95 px-4 py-3 flex gap-3 items-center">
                <span className="shrink-0 w-10 h-10 rounded-full bg-white/75 inline-flex items-center justify-center">
                  <Star fill="full" size={18} />
                </span>
                <span className="flex flex-col gap-1">
                  <span className="mono text-[10px]">You care most about</span>
                  <span className="font-display font-light text-xl leading-[1.1]">{priorityLabels[0] ?? "Not stated"}</span>
                </span>
              </div>
              <div className="flex-[0_1_280px] rounded-[22px] bg-white/60 border border-white/95 px-4 py-3 flex gap-3 items-center">
                <span className="shrink-0 w-10 h-10 rounded-full bg-white/75 inline-flex items-center justify-center">
                  <Star fill="half" size={18} />
                </span>
                <span className="flex flex-col gap-1">
                  <span className="mono text-[10px]">Most common trade-off here</span>
                  <span className="font-display font-light text-xl leading-[1.1] first-letter:uppercase">{topTradeLabel ?? "Not stated"}</span>
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ranked list */}
      <section className="relative max-w-[1280px] mx-auto px-4 sm:px-8 pt-8 pb-28" aria-labelledby="list-heading">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
          <StarBlob name="violet-blue" className="-right-[220px] top-[120px] w-[700px] h-[700px]" style={{ transform: "rotate(10deg)", opacity: 0.4 }} />
          <Glow color="peach" className="-left-[180px] top-[700px] w-[520px] h-[520px]" />
        </div>
        <div className="relative flex flex-wrap justify-between items-end gap-4">
          <div className="flex flex-col gap-2">
            <h2 id="list-heading" className="m-0 text-[clamp(28px,2.8vw,38px)] font-extralight leading-[1.05] tracking-[-0.02em]">
              {listTitle}
            </h2>
            <p className="m-0 text-sm text-[var(--color-text-muted)]">
              Ranked by fit to the priorities you chose ({priorityLabels.join(", ").toLowerCase()}), not by popularity.
              {ranker ? ` Ordering: ${ranker === "trained" ? "trained priority-matching model" : "rule-based baseline"}.` : ""}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <button type="button" onClick={onEdit} className="min-h-11 text-sm underline underline-offset-[3px]">
              Change priorities
            </button>
            <Link href="/ask" className="min-h-11 inline-flex items-center text-sm underline underline-offset-[3px]">
              Ask the AI assistant instead
            </Link>
          </div>
        </div>
        <div className="relative flex flex-wrap items-center gap-x-[18px] gap-y-3 mt-[22px] mb-[26px]">
          <label className="inline-flex items-center gap-2.5 text-sm text-[var(--color-text-muted)]">
            Sort by
            <select
              className="select-glass"
              value={sort}
              onChange={(e) => {
                setSort(e.target.value as SortKey);
                setShown(PAGE_SIZE);
              }}
            >
              <option value="match">Best match to your priorities</option>
              <option value="rating">Highest rated</option>
            </select>
          </label>
          <label className="inline-flex items-center gap-2.5 text-sm text-[var(--color-text-muted)]">
            Show
            <select
              className="select-glass"
              value={show}
              onChange={(e) => {
                setShow(e.target.value as ShowKey);
                setShown(PAGE_SIZE);
              }}
            >
              <option value="all">All results</option>
              <option value="good_fit">Good fit only</option>
            </select>
          </label>
          <label className="inline-flex items-center gap-2.5 text-sm text-[var(--color-text-muted)]">
            Budget
            <select
              className="select-glass"
              value={budget}
              onChange={(e) => {
                setShown(PAGE_SIZE);
                onBudget(e.target.value as BudgetKey);
              }}
            >
              <option value="any">No budget limit</option>
              {BUDGETS.filter((b) => b.key !== "any").map((b) => (
                <option key={b.key} value={b.key}>
                  {b.label}
                </option>
              ))}
            </select>
          </label>
          <span className="text-sm text-[var(--color-text-muted)]" role="status">
            {rows.length.toLocaleString("en-US")} product{rows.length === 1 ? "" : "s"} match
          </span>
        </div>

        {error && (
          <p role="alert" className="relative glass rounded-3xl px-5 py-3 text-sm mb-6">
            {error}
          </p>
        )}

        {rows.length === 0 ? (
          <div className="relative">
            <EmptyState
              title="No matches yet"
              body="Try choosing different priorities, the other filter, or a higher budget, or check back as more review data is added."
            />
          </div>
        ) : (
          <>
            <ul className="relative grid grid-cols-[repeat(auto-fill,minmax(min(340px,100%),1fr))] gap-5 items-stretch p-0 m-0">
              {rows.slice(0, shown).map((row, i) => (
                <ResultCard
                  key={row.productId}
                  product={row.product}
                  insight={row.insight}
                  rating={row.rating}
                  explanations={row.explanations}
                  tint={TINTS[i % TINTS.length]}
                  priorityQuery={priorityQuery}
                />
              ))}
            </ul>
            {shown < rows.length && (
              <div className="relative flex justify-center mt-8">
                <button type="button" onClick={() => setShown((c) => c + PAGE_SIZE)} className="btn-ghost h-12 px-6 text-sm">
                  Show {Math.min(PAGE_SIZE, rows.length - shown)} more ({(rows.length - shown).toLocaleString("en-US")} left)
                </button>
              </div>
            )}
          </>
        )}
      </section>

      <CompareBar category={category} rows={catalog} />
    </div>
  );
}
