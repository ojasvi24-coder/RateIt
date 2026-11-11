"use client";

import { useCompareSelection } from "@/lib/compareSelection";

export function CompareToggleButton({ productId, className }: { productId: string; className?: string }) {
  const { isSelected, toggle, ids, max } = useCompareSelection();
  const selected = isSelected(productId);
  const disabled = !selected && ids.length >= max;

  return (
    <button
      type="button"
      onClick={() => toggle(productId)}
      disabled={disabled}
      aria-pressed={selected}
      className={`inline-flex items-center gap-1.5 rounded-full border-2 px-3 py-1.5 text-xs font-semibold disabled:opacity-50 ${
        selected
          ? "border-[var(--color-ink)] bg-[var(--color-primary-bg)] text-[var(--color-primary-dark)] shadow-[var(--shadow-pop-sm)]"
          : "border-[var(--color-border-strong)] text-[var(--color-text-muted)]"
      } ${className ?? ""}`}
    >
      {selected ? "In compare" : "Add to compare"}
    </button>
  );
}
