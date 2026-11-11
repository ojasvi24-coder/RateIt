"use client";

import { useSavedItems } from "@/lib/savedItems";

export function SaveButton({ productId, className }: { productId: string; className?: string }) {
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
      aria-label={saved ? "Remove from saved" : "Save for later"}
      className={`inline-flex items-center gap-1.5 rounded-full border-2 px-3 py-1.5 text-xs font-semibold ${
        saved
          ? "border-[var(--color-ink)] bg-[var(--color-primary-bg)] text-[var(--color-primary-dark)] shadow-[var(--shadow-pop-sm)]"
          : "border-[var(--color-border-strong)] text-[var(--color-text-muted)]"
      } ${className ?? ""}`}
    >
      <span aria-hidden="true">{saved ? "★" : "☆"}</span>
      {saved ? "Saved" : "Save"}
    </button>
  );
}
