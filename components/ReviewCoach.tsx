"use client";

import { coachReview } from "@/lib/community/coach";

/**
 * Live help under the review box. Four small checks (what you used it for, how long, a concrete
 * detail, a downside) fill a meter as you write, one short tip says what to add next, and a chip
 * says whether the review will count toward comparisons and the AI. It never blocks posting and
 * does not reward length: a short, specific review fills the meter just as well as a long one.
 */
export function ReviewCoach({ text }: { text: string }) {
  const result = coachReview(text);
  const started = text.trim().length > 0;
  return (
    <div className="flex flex-col gap-2.5 rounded-xl border border-[var(--color-border-strong)] bg-[var(--color-bg-sunken)] p-3.5" data-testid="review-coach">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold uppercase tracking-wider text-[var(--color-text)]">Make it useful to the next shopper</span>
        <span
          aria-live="polite"
          className={`inline-flex items-center gap-1 rounded-full border-2 px-2.5 py-0.5 text-xs font-semibold ${
            result.counts
              ? "border-[var(--color-good)] bg-[var(--color-good-bg)] text-[var(--color-good)]"
              : "border-[var(--color-border-strong)] bg-[var(--color-bg-raised)] text-[var(--color-text-muted)]"
          }`}
        >
          <span aria-hidden="true">{result.counts ? "✓" : "○"}</span>
          {result.counts ? "Will count toward comparisons" : started ? "Will not count yet" : "Counts once it has a detail"}
        </span>
      </div>

      <div className="flex gap-1.5" aria-hidden="true">
        {result.checks.map((check, i) => (
          <span key={check.id} className={`h-2 flex-1 rounded-full border border-[var(--color-line)] ${i < result.met ? "bg-[var(--color-lime)]" : "bg-[var(--color-bg-raised)]"}`} />
        ))}
      </div>

      <ul className="grid gap-x-4 gap-y-1 text-xs sm:grid-cols-2" aria-label={`${result.met} of 4 helpful details`}>
        {result.checks.map((check) => (
          <li key={check.id} className={`flex items-center gap-1.5 ${check.met ? "font-semibold text-[var(--color-text)]" : "text-[var(--color-text-muted)]"}`}>
            <span aria-hidden="true" className={`flex h-4 w-4 items-center justify-center rounded-full border text-[10px] ${check.met ? "border-[var(--color-line)] bg-[var(--color-lime)]" : "border-[var(--color-border-strong)]"}`}>
              {check.met ? "✓" : ""}
            </span>
            {check.label}
            <span className="sr-only">{check.met ? " (done)" : " (not yet)"}</span>
          </li>
        ))}
      </ul>

      {result.nudge && <p className="text-xs font-medium text-[var(--color-primary-dark)]">{result.nudge}</p>}
    </div>
  );
}
