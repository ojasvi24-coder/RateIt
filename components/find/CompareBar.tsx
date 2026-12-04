"use client";

import Link from "next/link";
import { ProductPhoto } from "@/components/ProductPhoto";
import { useCompareSelection } from "@/lib/compareSelection";
import type { CategoryId } from "@/lib/types";
import type { CatalogRow } from "./types";

/** The floating "N products selected to compare" bar from the design. */
export function CompareBar({ category, rows }: { category: CategoryId; rows: CatalogRow[] }) {
  const { ids, clear } = useCompareSelection();
  if (ids.length === 0) return null;
  const known = ids.map((id) => rows.find((r) => r.product.id === id)).filter((r): r is CatalogRow => Boolean(r));

  return (
    <div className="glass fixed left-1/2 bottom-4 sm:bottom-6 z-40 -translate-x-1/2 flex items-center gap-3 sm:gap-3.5 py-2 pr-2 pl-3 rounded-full bg-white/75 max-w-[calc(100%-16px)]">
      <div className="hidden sm:flex" aria-hidden="true">
        {known.map(({ product }) => (
          <span key={product.id} className="w-10 h-10 -mr-2 rounded-full bg-white border-2 border-[var(--color-primary-bg)] inline-flex items-center justify-center overflow-hidden">
            <ProductPhoto
              photo={product.images.find((img) => img.kind === "official") ?? product.images[0]}
              category={product.category}
              name={product.name}
              className="w-9 h-9"
              contain
              px={80}
            />
          </span>
        ))}
      </div>
      <span className="text-sm sm:ml-2.5 whitespace-nowrap" role="status">
        {ids.length} selected<span className="hidden sm:inline"> to compare</span>
      </span>
      <Link href={`/compare?ids=${ids.map(encodeURIComponent).join(",")}&category=${category}`} className="btn-dark h-11 px-[22px] text-sm whitespace-nowrap hover:text-[var(--color-bg)]">
        Compare now
      </Link>
      <button type="button" onClick={clear} className="min-h-11 pl-1 pr-3 text-[13px] underline underline-offset-[3px]">
        Clear
      </button>
    </div>
  );
}
