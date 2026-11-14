import type { FitLabel } from "@/lib/types";

const CONFIG: Record<FitLabel, { text: string; icon: string; bg: string; fg: string }> = {
  good_fit: {
    text: "Good fit",
    icon: "✓",
    bg: "var(--color-good-bg)",
    fg: "var(--color-good)",
  },
  trade_off: {
    text: "Trade-off",
    icon: "⚠",
    bg: "var(--color-gold-bg)",
    fg: "var(--color-gold)",
  },
  mixed: {
    text: "Mixed",
    icon: "⇆",
    bg: "var(--color-blue-bg)",
    fg: "var(--color-blue)",
  },
  not_enough_reviews: {
    text: "Not enough reviews yet",
    icon: "?",
    bg: "var(--color-bg-raised)",
    fg: "var(--color-text-muted)",
  },
};

export function FitBadge({
  label,
  className,
  emptyText,
}: {
  label: FitLabel;
  className?: string;
  /** Replaces "Not enough reviews yet" for the no-evidence state, where a surface needs
   * more precise wording (the comparison says no review covers the priority). */
  emptyText?: string;
}) {
  const cfg = label === "not_enough_reviews" && emptyText ? { ...CONFIG[label], text: emptyText } : CONFIG[label];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-semibold border-2 border-[var(--color-ink)] shadow-[var(--shadow-pop-sm)] ${className ?? ""}`}
      style={{ backgroundColor: cfg.bg, color: cfg.fg }}
    >
      <span aria-hidden="true">{cfg.icon}</span>
      {cfg.text}
    </span>
  );
}
