import type { FitLabel } from "@/lib/types";
import { Star, type StarFill } from "./design/Star";

const CONFIG: Record<FitLabel, { text: string; star: StarFill; bg: string; border: string }> = {
  good_fit: { text: "Good fit", star: "full", bg: "rgba(255,193,150,.75)", border: "rgba(255,255,255,.9)" },
  trade_off: { text: "Trade-off", star: "half", bg: "rgba(192,174,255,.75)", border: "rgba(255,255,255,.9)" },
  mixed: { text: "Mixed", star: "half", bg: "rgba(215,213,255,.85)", border: "rgba(144,120,255,.45)" },
  not_enough_reviews: { text: "Not enough reviews yet", star: "empty", bg: "transparent", border: "rgba(30,26,34,.2)" },
};

/**
 * A verdict label: a star (full, half or outline) plus the words, so the meaning never rests on
 * color alone.
 */
export function FitBadge({
  label,
  className,
  emptyText,
  size = "md",
}: {
  label: FitLabel;
  className?: string;
  /** Replaces "Not enough reviews yet" for the no-evidence state, where a surface needs
   * more precise wording (the comparison says no review covers the priority). */
  emptyText?: string;
  size?: "sm" | "md";
}) {
  const cfg = label === "not_enough_reviews" && emptyText ? { ...CONFIG[label], text: emptyText } : CONFIG[label];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full font-medium text-[var(--color-ink)] backdrop-blur-[14px] ${
        size === "sm" ? "px-2.5 py-1 text-[11px]" : "px-3 py-1.5 text-xs"
      } ${className ?? ""}`}
      style={{ backgroundColor: cfg.bg, border: `1px solid ${cfg.border}` }}
    >
      <Star fill={cfg.star} size={size === "sm" ? 11 : 12} />
      {cfg.text}
    </span>
  );
}
