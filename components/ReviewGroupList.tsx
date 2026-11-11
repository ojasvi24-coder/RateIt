"use client";

import { useState } from "react";
import type { CategoryId, Review } from "@/lib/types";
import { ReviewCard } from "./ReviewCard";

const PAGE_SIZE = 4;
type StarFilter = "all" | 5 | 4 | 3 | 2 | 1;

/** Rounds a review's rating to a 1-5 star bucket, normalized to its own scale. */
function starBucket(review: Review): number | null {
  if (review.rating == null || !review.ratingScale) return null;
  const normalized = (review.rating / review.ratingScale) * 5;
  return Math.min(5, Math.max(1, Math.round(normalized)));
}

/**
 * Renders a source-type group of reviews with real pagination instead of a silent
 * `.slice(0, 4)`: every review that exists is reachable, and the "Load more" count is
 * always honest about how many are left. The group heading next to this component already
 * states the true total (see app/products/[id]/page.tsx), so this never shows a count that
 * disagrees with what a shopper can actually click through to. A star filter narrows the
 * same already-fetched array client-side.
 */
export function ReviewGroupList({ reviews, category }: { reviews: Review[]; category: CategoryId }) {
  const [shown, setShown] = useState(PAGE_SIZE);
  const [starFilter, setStarFilter] = useState<StarFilter>("all");

  const filtered = starFilter === "all" ? reviews : reviews.filter((r) => starBucket(r) === starFilter);
  const visible = filtered.slice(0, shown);
  const remaining = filtered.length - visible.length;

  return (
    <>
      <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by star rating">
        {(["all", 5, 4, 3, 2, 1] as StarFilter[]).map((key) => (
          <button
            key={key}
            type="button"
            aria-pressed={starFilter === key}
            onClick={() => {
              setStarFilter(key);
              setShown(PAGE_SIZE);
            }}
            className={`chip ${
              starFilter === key
                ? "border-[var(--color-primary)] bg-[var(--color-primary-bg)] text-[var(--color-primary-dark)]"
                : "text-[var(--color-text-muted)]"
            }`}
          >
            {key === "all" ? "All stars" : `${key} star${key === 1 ? "" : "s"}`}
          </button>
        ))}
      </div>
      {filtered.length === 0 ? (
        <p className="text-sm text-[var(--color-text-muted)]">No reviews at this star rating.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {visible.map((review) => (
            <ReviewCard key={review.id} review={review} category={category} />
          ))}
        </ul>
      )}
      {remaining > 0 && (
        <button
          type="button"
          onClick={() => setShown((s) => s + PAGE_SIZE)}
          className="self-start text-sm font-medium text-[var(--color-blue)] underline"
        >
          Load {Math.min(remaining, PAGE_SIZE)} more ({remaining} left)
        </button>
      )}
    </>
  );
}
