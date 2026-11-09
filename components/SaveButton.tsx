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
      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium ${
        saved
          ? "border-[var(--color-primary)] bg-[var(--color-primary-bg)] text-[var(--color-primary-dark)]"
          : "border-[var(--color-border)] text-[var(--color-text-muted)]"
      } ${className ?? ""}`}
    >
      <span aria-hidden="true">{saved ? "★" : "☆"}</span>
      {saved ? "Saved" : "Save"}
    </button>
  );
}
