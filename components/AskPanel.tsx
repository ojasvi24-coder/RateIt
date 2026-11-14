"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { defaultQuestions, type CoveredTopic, type QuestionKind } from "@/lib/assistant/askPrompts";

interface AskResult {
  answer: string;
  evidence: string | null;
  drawback: string | null;
  otherChoice: string | null;
  evidenceGap: string | null;
  favoredProductId: string | null;
  products: { slug: string; name: string }[];
  sources: { reviewId: string; productSlug: string; snippet: string }[];
}

const BUDGETS: { label: string; cents: number | null }[] = [
  { label: "No budget set", cents: null },
  { label: "Under $25", cents: 2500 },
  { label: "Under $50", cents: 5000 },
  { label: "Under $100", cents: 10000 },
  { label: "Under $250", cents: 25000 },
  { label: "Under $500", cents: 50000 },
];

type Status = "idle" | "loading" | "done" | "error";

/**
 * Default questions for the product (or comparison) the shopper is looking at. Nothing is asked
 * until a shopper taps a question, and a repeated question is served from the cache.
 */
export function AskPanel({
  mode,
  category,
  productIds,
  reviewVersions,
  priorities,
}: {
  mode: "product" | "compare";
  category: string;
  productIds: string[];
  reviewVersions: Record<string, number>;
  priorities: string[];
  priceCents?: number | null;
}) {
  const [topics, setTopics] = useState<CoveredTopic[]>([]);
  const idsKey = productIds.join(",");
  useEffect(() => {
    let live = true;
    fetch(`/api/ask/topics?category=${encodeURIComponent(category)}&slugs=${encodeURIComponent(idsKey)}`)
      .then((r) => (r.ok ? r.json() : { topics: [] }))
      .then((d: { topics?: CoveredTopic[] }) => live && setTopics(d.topics ?? []))
      .catch(() => live && setTopics([]));
    return () => {
      live = false;
    };
  }, [category, idsKey]);
  const questions = defaultQuestions(productIds.length, topics);
  const [budgetCents, setBudgetCents] = useState<number | null>(null);
  const [custom, setCustom] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [asked, setAsked] = useState<string | null>(null);
  const [result, setResult] = useState<AskResult | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function ask(kind: QuestionKind, question: string) {
    setStatus("loading");
    setAsked(question);
    setResult(null);
    setMessage(null);
    try {
      const response = await fetch("/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slugs: productIds, kind, question, priorities, budgetCents, reviewVersions }),
      });
      const data = (await response.json()) as { answer?: AskResult; error?: string };
      if (!response.ok || !data.answer) {
        setMessage(data.error ?? "The assistant could not answer that right now.");
        setStatus("error");
        return;
      }
      setResult(data.answer);
      setStatus("done");
    } catch {
      setMessage("Could not reach the assistant. Try again.");
      setStatus("error");
    }
  }

  const favored = result?.favoredProductId ? result.products.find((p) => p.slug === result.favoredProductId) : null;

  return (
    <section aria-labelledby="ask-heading" className="card p-5 flex flex-col gap-4" data-testid="ask-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="ask-heading" className="text-xl font-serif-heading">
          {mode === "compare" ? "Ask about this comparison" : "Ask about this product"}
        </h2>
        <label className="flex items-center gap-2 text-sm text-[var(--color-text-muted)]">
          My budget
          <select
            value={budgetCents ?? ""}
            onChange={(e) => setBudgetCents(e.target.value ? Number(e.target.value) : null)}
            className="rounded-md border border-[var(--color-border-strong)] bg-[var(--color-bg-raised)] px-2 py-1.5 text-[var(--color-text)]"
          >
            {BUDGETS.map((b) => (
              <option key={b.label} value={b.cents ?? ""}>
                {b.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <ul className="flex flex-wrap gap-2" aria-label="Suggested questions">
        {questions.map((q) => (
          <li key={q.id}>
            <button
              type="button"
              onClick={() => ask(q.kind, q.text)}
              disabled={status === "loading"}
              className="chip min-h-11 px-4 py-2 text-sm font-semibold border-[var(--color-ink)] bg-[var(--color-bg-raised)] hover:bg-[var(--color-primary-bg)] disabled:opacity-60"
            >
              {q.text}
            </button>
          </li>
        ))}
      </ul>

      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (custom.trim().length >= 3) void ask(productIds.length >= 2 ? "which_fits" : "category", custom.trim());
        }}
      >
        <label htmlFor="ask-custom" className="sr-only">
          Ask your own question
        </label>
        <input
          id="ask-custom"
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
          maxLength={200}
          placeholder="Or ask your own question"
          className="flex-1 min-w-0 rounded-full border-2 border-[var(--color-border-strong)] bg-[var(--color-bg-raised)] px-4 py-2 text-sm"
        />
        <button type="submit" disabled={status === "loading" || custom.trim().length < 3} className="btn-pop bg-[var(--color-primary-dark)] text-white px-4 py-2 text-sm disabled:opacity-60">
          Ask
        </button>
      </form>

      <div aria-live="polite" className="flex flex-col gap-2">
        {status === "loading" && <p className="text-sm text-[var(--color-text-muted)]">Reading the reviews...</p>}
        {status === "error" && (
          <p role="status" className="text-sm text-[var(--color-primary-dark)]">
            {message} Everything else on this page still works.
          </p>
        )}
        {status === "done" && result && (
          <div className="flex flex-col gap-2" data-testid="ask-answer">
            {asked && <p className="text-xs font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">{asked}</p>}
            <p className="text-base font-semibold text-[var(--color-text)]">
              {favored ? `${favored.name.split(/[,(]/)[0].slice(0, 40)}: ` : ""}
              {result.answer}
            </p>
            {result.evidence && <p className="text-sm text-[var(--color-text)]">{result.evidence}</p>}
            {result.drawback && (
              <p className="text-sm text-[var(--color-text)]">
                <span className="font-semibold">Drawback: </span>
                {result.drawback}
              </p>
            )}
            {result.otherChoice && (
              <p className="text-sm text-[var(--color-text)]">
                <span className="font-semibold">The other choice: </span>
                {result.otherChoice}
              </p>
            )}
            {result.evidenceGap && <p className="text-xs text-[var(--color-text-muted)]">Evidence gap: {result.evidenceGap}</p>}
            {result.sources.length > 0 && (
              <p className="text-xs text-[var(--color-text-muted)]">
                Based on {result.sources.length} review{result.sources.length === 1 ? "" : "s"}.{" "}
                {[...new Set(result.sources.map((s) => s.productSlug))].map((slug) => (
                  <Link key={slug} href={`/products/${slug}#reviews`} className="underline mr-2">
                    Read the reviews{result.products.length > 1 ? ` for ${result.products.find((p) => p.slug === slug)?.name.split(/[,(]/)[0].slice(0, 28)}` : ""}
                  </Link>
                ))}
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
