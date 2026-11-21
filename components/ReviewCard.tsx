import type { ReactNode } from "react";
import type { CategoryId, Review } from "@/lib/types";
import { getCategoryConfig } from "@/lib/matching/categories";
import { formatRelativeDate } from "@/lib/format";
import { SourceChip, DisclosureChip } from "./SourceChip";

export function ReviewCard({
  review,
  category,
  matchReason,
  badge,
}: {
  review: Review;
  category: CategoryId;
  matchReason?: string;
  /** Shown first in the header row, for example a "Short review" marker. */
  badge?: ReactNode;
}) {
  const categoryConfig = getCategoryConfig(category);
  const tagLabels = review.reviewerContextTags.map(
    (t) => categoryConfig.contextTagLabels[t] ?? t,
  );

  return (
    <li className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-raised)] p-4 flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {badge}
        <SourceChip sourceType={review.sourceType} />
        <DisclosureChip disclosure={review.disclosure} />
        <span className="text-xs text-[var(--color-text-muted)]">
          {formatRelativeDate(review.publishedAt)}
        </span>
      </div>
      <p className="text-[var(--color-text)]">&ldquo;{review.text}&rdquo;</p>
      {tagLabels.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Reviewer context">
          {tagLabels.map((label) => (
            <li
              key={label}
              className="text-xs rounded-full border border-[var(--color-border)] px-2 py-0.5 text-[var(--color-text-muted)]"
            >
              {label}
            </li>
          ))}
        </ul>
      )}
      {matchReason && (
        <p className="text-xs text-[var(--color-primary-dark)]">{matchReason}</p>
      )}
      <div className="flex items-center justify-between text-sm">
        <span className="text-[var(--color-text-muted)]">{review.sourceName}</span>
        {review.url ? (
          <a
            href={review.url}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[var(--color-blue)] underline"
          >
            Open original
          </a>
        ) : (
          <span className="text-[var(--color-text-muted)]">Source link not stated</span>
        )}
      </div>
    </li>
  );
}
