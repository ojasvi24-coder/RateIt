"use client";

import { Suspense, useEffect, useRef, useState, useTransition } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import type { Product, Review } from "@/lib/types";
import { formatPrice } from "@/lib/formatPrice";
import { shortProductName } from "@/lib/productDisplayName";
import { ProductPhoto } from "@/components/ProductPhoto";
import { AssistantMascot } from "@/components/mascot/AssistantMascot";

interface AssistantLine {
  product: Product;
  line: string;
  supportingReviews: Review[];
}

interface AssistantResult {
  bestMatch: AssistantLine | null;
  mostImportantTradeoff: AssistantLine | null;
  alternative: AssistantLine | null;
  evidenceLimited: boolean;
}

type TurnStatus = "loading" | "done" | "not_configured" | "error";

interface Turn {
  id: string;
  query: string;
  status: TurnStatus;
  result: AssistantResult | null;
  errorMessage: string | null;
}

// Ordered deliberately: the first two match categories this catalog actually has real,
// reviewed products in (headphones, phones), verified to return a confident answer.
// The last one (running shoes) has zero real products right now, verified to honestly
// return "not enough data" rather than fail or guess, so a shopper's first click also
// shows that this app will say so plainly instead of making something up.
const EXAMPLES = [
  "A comfortable pair of headphones for long flights",
  "A reliable prepaid phone for an older parent",
  "A marathon training shoe for someone with wide feet",
];

/** One line of the 3-line answer: a real product, a short grounded sentence about it,
 * and a link to the product page where the full supporting reviews are already shown
 * (never duplicated inline here, keeping each answer to the three short lines the brief
 * asks for, not a report). */
function AnswerLine({ label, line }: { label: string; line: AssistantLine }) {
  return (
    <div className="flex items-start gap-3">
      <ProductPhoto
        photo={line.product.images.find((img) => img.kind === "official") ?? line.product.images[0]}
        category={line.product.category}
        name={line.product.name}
        className="w-12 h-12 shrink-0"
      />
      <div className="flex-1 min-w-0">
        <p className="text-xs font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">{label}</p>
        <p className="text-sm text-[var(--color-text)]">{line.line}</p>
        <Link href={`/products/${line.product.id}`} className="text-sm underline" title={line.product.name}>
          {shortProductName(line.product.name)}
        </Link>
        <span className="text-xs text-[var(--color-text-muted)]">
          {" "}
          · {formatPrice(line.product)} · {line.supportingReviews.length} review
          {line.supportingReviews.length === 1 ? "" : "s"} cited
        </span>
      </div>
    </div>
  );
}

function AskPageInner() {
  const searchParams = useSearchParams();
  const prefill = searchParams.get("q") ?? "";
  const [query, setQuery] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [, startTransition] = useTransition();
  const bottomRef = useRef<HTMLDivElement>(null);

  const ask = async (q: string) => {
    if (!q.trim()) return;
    const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    setTurns((prev) => [...prev, { id, query: q, status: "loading", result: null, errorMessage: null }]);
    setQuery("");
    try {
      const res = await fetch("/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: q }),
      });
      if (res.status === 503) {
        setTurns((prev) => prev.map((t) => (t.id === id ? { ...t, status: "not_configured" } : t)));
        return;
      }
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        setTurns((prev) =>
          prev.map((t) =>
            t.id === id ? { ...t, status: "error", errorMessage: data?.error ?? "Something went wrong." } : t,
          ),
        );
        return;
      }
      const data = (await res.json()) as AssistantResult;
      setTurns((prev) => prev.map((t) => (t.id === id ? { ...t, status: "done", result: data } : t)));
    } catch {
      setTurns((prev) =>
        prev.map((t) => (t.id === id ? { ...t, status: "error", errorMessage: "Could not reach the assistant." } : t)),
      );
    }
  };

  useEffect(() => {
    if (prefill.trim()) {
      startTransition(() => {
        ask(prefill);
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [turns]);

  const isBusy = turns.some((t) => t.status === "loading");

  return (
    <div className="max-w-2xl mx-auto px-4 py-10 flex flex-col gap-8">
      <div>
        <h1 className="text-4xl font-serif-heading flex items-center gap-3">
          Ask RateIt
          <AssistantMascot active={isBusy} />
        </h1>
        <p className="mt-3 text-sm text-[var(--color-text)]">
          Describe what you need, in your own words. This uses an AI model (via Groq) to read
          the reviews actually stored in this app&apos;s database, nothing else. It will only
          cite reviews that actually exist here, and says so when the data is too thin to
          answer confidently.
        </p>
      </div>

      {turns.length === 0 && (
        <div className="flex flex-wrap gap-2">
          {EXAMPLES.map((ex) => (
            <button
              key={ex}
              type="button"
              onClick={() => ask(ex)}
              className="chip text-[var(--color-text-muted)] hover:border-[var(--color-primary)] hover:text-[var(--color-primary-dark)]"
            >
              {ex}
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-col gap-6">
        {turns.map((turn) => (
          <div key={turn.id} className="flex flex-col gap-3">
            <div className="self-end max-w-[85%] rounded-2xl rounded-tr-sm bg-[var(--color-primary-dark)] text-white px-4 py-2.5 text-sm">
              {turn.query}
            </div>

            {turn.status === "loading" && (
              <div className="self-start max-w-[85%] flex items-center gap-2 rounded-2xl rounded-tl-sm bg-[var(--color-bg-raised)] border border-[var(--color-border)] px-4 py-2.5 text-sm text-[var(--color-text-muted)]">
                <AssistantMascot active className="shrink-0" />
                Reading the stored reviews...
              </div>
            )}

            {turn.status === "not_configured" && (
              <div className="rounded-lg border border-[var(--color-gold)] bg-[var(--color-gold-bg)] p-4 text-sm text-[var(--color-text)]">
                <p className="font-medium">The AI assistant is not set up on this server.</p>
                <p className="mt-1">
                  Add a <code>GROQ_API_KEY</code> to <code>.env.local</code> and restart
                  the dev server to enable it. In the meantime, try{" "}
                  <Link href="/find" className="underline text-[var(--color-blue)]">
                    the priority picker
                  </Link>
                  , which does not need an API key.
                </p>
              </div>
            )}

            {turn.status === "error" && (
              <p className="text-sm text-[var(--color-primary-dark)]">{turn.errorMessage}</p>
            )}

            {turn.status === "done" && turn.result && (
              <div className="card p-5 flex flex-col gap-4">
                {!turn.result.bestMatch ? (
                  <p className="text-sm text-[var(--color-text)]">
                    Not enough reviews here to answer this confidently yet.
                  </p>
                ) : (
                  <>
                    <AnswerLine label="Best match" line={turn.result.bestMatch} />
                    {turn.result.mostImportantTradeoff && (
                      <AnswerLine label="Most important trade-off" line={turn.result.mostImportantTradeoff} />
                    )}
                    {turn.result.alternative && <AnswerLine label="Alternative" line={turn.result.alternative} />}
                    {turn.result.evidenceLimited && (
                      <p className="text-xs text-[var(--color-text-muted)]">
                        Evidence for this is thinner than usual; take it as a starting point, not the final word.
                      </p>
                    )}
                    {(() => {
                      const ids = [turn.result.bestMatch, turn.result.alternative]
                        .filter((l): l is AssistantLine => l !== null)
                        .map((l) => l.product.id);
                      return (
                        ids.length >= 2 && (
                          <Link
                            href={`/compare?ids=${ids.join(",")}&category=${turn.result.bestMatch.product.category}`}
                            className="self-start rounded-full border border-[var(--color-primary)] text-[var(--color-primary-dark)] px-4 py-2 text-sm font-medium"
                          >
                            Compare these {ids.length} products
                          </Link>
                        )
                      );
                    })()}
                  </>
                )}
              </div>
            )}
          </div>
        ))}
        <div ref={bottomRef} />
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask(query);
        }}
        className="flex flex-col gap-3 sticky bottom-4 card p-4"
      >
        <label htmlFor="assistant-query" className="text-sm font-medium text-[var(--color-text)]">
          {turns.length === 0 ? "What are you looking for?" : "Ask a follow-up"}
        </label>
        <div className="flex flex-col sm:flex-row gap-2">
          <textarea
            id="assistant-query"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            rows={2}
            placeholder="for example, headphones for 12 hour flights that work with glasses"
            className="flex-1 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg)] px-3 py-2 text-sm"
          />
          <button
            type="submit"
            disabled={isBusy || !query.trim()}
            className="self-start sm:self-stretch rounded-full bg-[var(--color-primary-dark)] text-white px-6 py-3 text-sm font-medium disabled:opacity-60 whitespace-nowrap"
          >
            {isBusy ? "Thinking..." : "Ask"}
          </button>
        </div>
      </form>
    </div>
  );
}

export default function AskPage() {
  return (
    <Suspense fallback={null}>
      <AskPageInner />
    </Suspense>
  );
}
