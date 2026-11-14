import { getProductSummary, type SummarySource } from "@/lib/assistant/productSummary";
import { formatRelativeDate } from "@/lib/format";

export async function AiProductSummary({ source }: { source: SummarySource }) {
  const summary = await getProductSummary(source);
  if (!summary) return null;

  return (
    <section
      aria-labelledby="ai-summary-heading"
      className="rounded-lg border border-[var(--color-primary)] bg-[var(--color-primary-bg)] p-5 flex flex-col gap-4"
    >
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h2 id="ai-summary-heading" className="text-xl font-serif-heading text-[var(--color-primary-dark)]">
          AI-generated summary
        </h2>
        <span className="text-xs text-[var(--color-text-muted)]">
          Generated from stored reviews by AI {summary.cached ? "(cached) " : ""}
          {formatRelativeDate(summary.generatedAt)}
        </span>
      </div>

      {summary.notEnoughData && (
        <p className="text-sm text-[var(--color-text)]">
          Not enough reviews yet to summarize this confidently.
        </p>
      )}

      {summary.promptVersion === "v2" ? (
        <dl className="flex flex-col gap-3 text-sm" data-testid="ai-summary-two-part">
          {summary.pros[0] && (
            <div>
              <dt className="font-medium text-[var(--color-text)]">Strength</dt>
              <dd className="mt-1 text-[var(--color-text)]">{summary.pros[0]}</dd>
            </div>
          )}
          {summary.cons[0] && (
            <div>
              <dt className="font-medium text-[var(--color-text)]">Drawback</dt>
              <dd className="mt-1 text-[var(--color-text)]">{summary.cons[0]}</dd>
            </div>
          )}
          {summary.evidenceNote && (
            <p className="text-xs text-[var(--color-text-muted)]">Evidence gap: {summary.evidenceNote}</p>
          )}
        </dl>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
          {summary.pros.length > 0 && (
            <div>
              <p className="font-medium text-[var(--color-text)]">Pros</p>
              <ul className="mt-1 flex flex-col gap-1 text-[var(--color-text)]">
                {summary.pros.map((p) => (
                  <li key={p}>&bull; {p}</li>
                ))}
              </ul>
            </div>
          )}
          {summary.cons.length > 0 && (
            <div>
              <p className="font-medium text-[var(--color-text)]">Cons</p>
              <ul className="mt-1 flex flex-col gap-1 text-[var(--color-text)]">
                {summary.cons.map((c) => (
                  <li key={c}>&bull; {c}</li>
                ))}
              </ul>
            </div>
          )}
          {summary.recurringComplaints.length > 0 && (
            <div>
              <p className="font-medium text-[var(--color-text)]">Recurring complaints</p>
              <ul className="mt-1 flex flex-col gap-1 text-[var(--color-text)]">
                {summary.recurringComplaints.map((c) => (
                  <li key={c}>&bull; {c}</li>
                ))}
              </ul>
            </div>
          )}
          {summary.bestFitUseCases.length > 0 && (
            <div>
              <p className="font-medium text-[var(--color-text)]">Best fit for</p>
              <ul className="mt-1 flex flex-col gap-1 text-[var(--color-text)]">
                {summary.bestFitUseCases.map((u) => (
                  <li key={u}>&bull; {u}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      <p className="text-xs text-[var(--color-text-muted)]">
        Based on {summary.supportingReviewIds.length} cited review
        {summary.supportingReviewIds.length === 1 ? "" : "s"} from this page, shown below in
        &ldquo;People like you found&rdquo; and &ldquo;More reviews&rdquo;. This is a generated
        summary and an inference from those reviews, not a manufacturer specification.
      </p>
    </section>
  );
}
