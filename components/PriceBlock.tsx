import { formatPrice, isHandCheckedPrice, priceDisplayLabel } from "@/lib/formatPrice";

/**
 * A price with its age made visible: the amount in bold, and beside it a small chip saying whether
 * it is a listed price from a dated snapshot (clock icon) or one checked on Amazon by hand (tick
 * icon). The label is text with an icon, never color alone. A price with no label (for example
 * "Price unavailable") shows just the text.
 */
export function PriceBlock({
  product,
  size = "md",
}: {
  product: { priceCurrency: string | null; priceAmountCents: number | null; priceText: string | null; priceObservedAt?: string | null };
  size?: "md" | "lg";
}) {
  const fullLabel = priceDisplayLabel(product);
  // A shorter chip ("Listed Sep 2023") so it stays on one line in narrow tiles; the full wording is on hover.
  const label = fullLabel?.replace(/^Listed price \((.+)\)$/, "Listed $1").replace(/^Checked on Amazon \((.+)\)$/, "Checked $1") ?? null;
  const checked = isHandCheckedPrice(product);
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span className={`font-bold text-[var(--color-text)] ${size === "lg" ? "text-xl" : "text-base"}`}>{formatPrice(product)}</span>
      {label && (
        <span
          title={product.priceText ?? fullLabel ?? undefined}
          className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-semibold leading-tight ${
            checked
              ? "border-[var(--color-good)] bg-[var(--color-good-bg)] text-[var(--color-good)]"
              : "border-[var(--color-border-strong)] bg-[var(--color-bg-sunken)] text-[var(--color-text-muted)]"
          }`}
        >
          {checked ? (
            <span aria-hidden="true">✓</span>
          ) : (
            <svg viewBox="0 0 16 16" width="10" height="10" aria-hidden="true" focusable="false">
              <circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
              <path d="M8 4.5V8l2.5 1.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
            </svg>
          )}
          {label}
        </span>
      )}
    </div>
  );
}
