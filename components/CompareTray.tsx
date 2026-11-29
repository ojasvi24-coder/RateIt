"use client";

import Link from "next/link";
import { useCompareSelection } from "@/lib/compareSelection";
import type { CategoryId } from "@/lib/types";

export function CompareTray({ category }: { category: CategoryId }) {
  const { ids, clear } = useCompareSelection();

  if (ids.length < 2) return null;

  return (
    <div className="sticky bottom-4 z-30 mx-auto w-fit max-w-[calc(100%-2rem)]">
      <div className="card flex items-center gap-4 px-5 py-3 shadow-[var(--shadow-raised)]">
        <p className="text-sm font-medium text-[var(--color-text)]">
          {ids.length} product{ids.length === 1 ? "" : "s"} selected to compare
        </p>
        <Link
          href={`/compare?ids=${ids.join(",")}&category=${category}`}
          className="rounded-full bg-[var(--color-ink)] text-[var(--color-bg)] px-4 py-2 text-sm font-medium whitespace-nowrap"
        >
          Compare now
        </Link>
        <button
          type="button"
          onClick={clear}
          className="text-sm text-[var(--color-text-muted)] underline whitespace-nowrap"
        >
          Clear
        </button>
      </div>
    </div>
  );
}
