"use client";

import { useState } from "react";
import type { CategoryId, Review } from "@/lib/types";
import { ReviewCard } from "./ReviewCard";

const PAGE_SIZE = 4;

/**
 * Renders a source-type group of reviews with real pagination instead of a silent
 * `.slice(0, 4)`: every review that exists is reachable, and the "Load more" count is
 * always honest about how many are left. The group heading next to this component already
 * states the true total (see app/products/[id]/page.tsx), so this never shows a count that
 * disagrees with what a shopper can actually click through to.
 */
export function ReviewGroupList({ reviews, category }: { reviews: Review[]; category: CategoryId }) {
  const [shown, setShown] = useState(PAGE_SIZE);
  const visible = reviews.slice(0, shown);
  const remaining = reviews.length - visible.length;

  return (
    <>
      <ul className="flex flex-col gap-3">
        {visible.map((review) => (
          <ReviewCard key={review.id} review={review} category={category} />
        ))}
      </ul>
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
