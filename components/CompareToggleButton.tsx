"use client";

import { useCompareSelection } from "@/lib/compareSelection";

export function CompareToggleButton({
  productId,
  className,
  addLabel = "Add to compare",
}: {
  productId: string;
  className?: string;
  addLabel?: string;
}) {
  const { isSelected, toggle, ids, max } = useCompareSelection();
  const selected = isSelected(productId);
  const disabled = !selected && ids.length >= max;

  return (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        toggle(productId);
      }}
      disabled={disabled}
      aria-pressed={selected}
      title={disabled ? `You can compare up to ${max} products. Remove one first.` : undefined}
      className={`inline-flex min-h-[46px] items-center justify-center rounded-full px-[18px] text-sm whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed ${
        selected ? "bg-[var(--color-ink)] text-[var(--color-bg)] border border-[var(--color-ink)] font-medium" : "btn-ghost font-normal"
      } ${className ?? ""}`}
    >
      {selected ? (
        <>
          <span aria-hidden="true">✓&nbsp;</span>In compare
        </>
      ) : (
        addLabel
      )}
    </button>
  );
}
