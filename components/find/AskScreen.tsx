/* eslint-disable @next/next/no-img-element */
"use client";

import { useMemo, useState } from "react";
import { FitBadge } from "@/components/FitBadge";
import { Glow, StarBlob } from "@/components/design/Glow";
import { Sparkle } from "@/components/design/Star";
import { shortProductName } from "@/lib/productDisplayName";
import type { CategoryOption, PopExample, TrySuggestion } from "./types";

const POP_SPOTS = [
  // Kept in the upper part of the screen so a card never slides under the footer.
  "pop right-[4%] top-[80px]",
  "pop pop-2 left-[4%] top-[300px]",
  "pop pop-3 left-[6%] top-[60px]",
  "pop pop-4 right-[5%] top-[320px]",
];
const POP_TINTS = ["#EFEBF7", "#F6EDE4", "#F6E8E2", "#EFEBF7"];

/** Real catalog products drifting in and out beside the search box. Decorative only. */
function PopCards({ examples }: { examples: PopExample[] }) {
  return (
    <>
      {examples.slice(0, 4).map((ex, i) => (
        <div key={ex.id} className={`absolute w-[210px] ${POP_SPOTS[i]}`} aria-hidden="true">
          <div className="glass floaty rounded-3xl p-3 bg-white/50 flex flex-col gap-2">
            <div className="h-[124px] rounded-2xl flex items-center justify-center overflow-hidden" style={{ background: POP_TINTS[i] }}>
              {ex.photoUrl && <img src={ex.photoUrl} alt="" className="h-[104px] w-[150px] object-contain mix-blend-multiply" />}
            </div>
            <span className="text-[13px] px-1 line-clamp-1">{shortProductName(ex.name)}</span>
            <div className="flex items-center justify-between px-1 pb-0.5">
              <span className="font-display font-extralight text-[30px] leading-none">{ex.average !== null ? ex.average.toFixed(1) : ""}</span>
              <FitBadge label={ex.fit} size="sm" />
            </div>
          </div>
        </div>
      ))}
    </>
  );
}

export function AskScreen({
  initialQuery,
  notice,
  suggestions,
  categories,
  examples,
  onSubmit,
  onPickSuggestion,
  onBrowseCategories,
}: {
  initialQuery: string;
  notice: string | null;
  suggestions: TrySuggestion[];
  categories: CategoryOption[];
  examples: PopExample[];
  onSubmit: (query: string) => void;
  onPickSuggestion: (s: TrySuggestion) => void;
  onBrowseCategories: () => void;
}) {
  const [query, setQuery] = useState(initialQuery);
  const lower = query.trim().toLowerCase();

  // Type-ahead from what the site can actually answer: the evidence-backed suggestions and the
  // names of categories that have products.
  const pool = useMemo(() => [...suggestions.map((s) => s.label), ...categories.map((c) => c.label)], [suggestions, categories]);
  const matches =
    lower.length >= 2
      ? pool
          .filter((p) => p.toLowerCase().includes(lower) && p.toLowerCase() !== lower)
          .slice(0, 5)
          .map((p) => {
            const i = p.toLowerCase().indexOf(lower);
            return { full: p, head: p.slice(0, i + lower.length), tail: p.slice(i + lower.length) };
          })
      : [];

  const submit = (value: string) => {
    if (value.trim()) onSubmit(value.trim());
  };

  return (
    <div className="relative">
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-[1400px] overflow-hidden">
        <StarBlob name="orange-violet" className="-right-40 top-[110px] w-[760px] h-[760px]" style={{ transform: "rotate(-10deg)" }} />
        <Glow color="violet" className="-left-[90px] top-[60px] w-[300px] h-[300px]" />
        <Glow color="lemon" className="left-[12%] top-[760px] w-[260px] h-[260px]" />
        <PopCards examples={examples} />
      </div>

      <div className="relative z-[2] max-w-[880px] mx-auto px-4 sm:px-8 pt-8 sm:pt-12 pb-16 sm:pb-20 flex flex-col items-center gap-5 text-center">
        <span className="glass inline-flex items-center gap-2 rounded-full px-[18px] py-[9px] text-[13px]">
          <Sparkle size={14} />
          Reviews that matter to you
        </span>
        <h1 className="m-0 text-[clamp(38px,4.6vw,64px)] font-extralight leading-[1.05] tracking-[-0.025em]">
          Find your next favorite.
          <br />
          <span className="font-normal">Backed by real reviews.</span>
        </h1>
        <p className="m-0 max-w-[620px] text-[17px] leading-[1.55] text-[var(--color-text-muted)]">
          Tell us what matters to you. RateIt reads real reviews, shows what fits and what is a trade-off, and links every claim to who said
          it.
        </p>

        {notice && (
          <p role="status" className="glass m-0 max-w-[620px] rounded-3xl px-5 py-3 text-sm text-[var(--color-text)]">
            {notice}
          </p>
        )}

        <form
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            submit(query);
          }}
          className="relative w-full max-w-[820px] mt-2.5"
        >
          <label htmlFor="ask" className="sr-only">
            Search a product, or describe what you need
          </label>
          <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
            <div className="glass flex-1 min-w-0 flex items-center gap-3 px-6 h-14 rounded-full bg-white/60 has-[input:focus-visible]:outline has-[input:focus-visible]:outline-[3px] has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-[var(--color-primary)]">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#5F5866" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true" className="shrink-0">
                <circle cx="11" cy="11" r="6" />
                <path d="M20 20l-4.5-4.5" />
              </svg>
              <input
                id="ask"
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search a product, or describe what you need…"
                autoComplete="off"
                aria-describedby={matches.length > 0 ? "ask-suggest" : undefined}
                className="flex-1 min-w-0 h-[52px] border-0 bg-transparent text-base text-[var(--color-text)] outline-none focus-visible:outline-none placeholder:text-[var(--color-text-soft)]"
              />
            </div>
            <button type="submit" className="btn-dark h-14 px-8 text-base">
              Search
            </button>
          </div>
          {matches.length > 0 && (
            <div
              id="ask-suggest"
              className="glass absolute left-0 right-0 top-[128px] sm:top-[64px] z-[4] rounded-3xl p-2 flex flex-col bg-white/85 text-left"
            >
              <span className="sr-only">Suggestions:</span>
              {matches.map((m) => (
                <button
                  key={m.full}
                  type="button"
                  onClick={() => setQuery(m.full)}
                  className="flex items-center gap-3 min-h-12 px-4 rounded-2xl text-left text-[15px] hover:bg-white"
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#5F5866" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                    <circle cx="11" cy="11" r="6" />
                    <path d="M20 20l-4.5-4.5" />
                  </svg>
                  <span>
                    <span className="text-[var(--color-text)]">{m.head}</span>
                    <span className="text-[var(--color-text-soft)]">{m.tail}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </form>

        {suggestions.length > 0 && (
          <div className="w-full max-w-[820px] flex flex-wrap items-center gap-1.5 text-left">
            <span className="mono mr-1">Try</span>
            {suggestions.map((s) => (
              <button key={s.label} type="button" className="min-h-8 rounded-full border border-[rgba(30,26,34,.12)] bg-transparent px-3 text-[13px] text-[var(--color-text-muted)] hover:border-[var(--color-ink)] hover:text-[var(--color-text)] transition-colors" onClick={() => onPickSuggestion(s)}>
                {s.label}
              </button>
            ))}
          </div>
        )}

        <button type="button" onClick={onBrowseCategories} className="mt-1 p-2 text-[15px] underline underline-offset-4">
          Or pick a category and your priorities instead
        </button>
      </div>
    </div>
  );
}
