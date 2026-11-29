"use client";

import { useSavedItems } from "@/lib/savedItems";
import { Star } from "./design/Star";

export function SaveButton({ productId, className, productName }: { productId: string; className?: string; productName?: string }) {
  const { isSaved, toggleSaved } = useSavedItems();
  const saved = isSaved(productId);

  return (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        const willBeSaved = !saved;
        toggleSaved(productId);
        if (willBeSaved) {
          window.dispatchEvent(new CustomEvent("rateit:product-saved"));
        }
      }}
      aria-pressed={saved}
      aria-label={productName ? `${saved ? "Remove" : "Save"} ${productName}` : saved ? "Remove from saved" : "Save for later"}
      className={`glass inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[13px] text-[var(--color-text)] ${className ?? ""}`}
    >
      <Star fill={saved ? "full" : "empty"} size={13} />
      {saved ? "Saved" : "Save"}
    </button>
  );
}
