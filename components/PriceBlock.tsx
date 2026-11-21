import { formatPrice, hasCurrentUsdPrice, isHandCheckedPrice, isPriceFresh, priceDisplayLabel } from "@/lib/formatPrice";

/**
 * A price with its age made visible. A price checked in the last 30 days shows as an amount in bold
 * with a small tick chip ("Checked Nov 2026"). A price older than that is not shown: the block says
 * "Price unavailable" in a quieter style, with a clock chip saying when it was last checked ("Last
 * checked Sep 2023"). Chips are text with an icon, never color alone.
 */
export function PriceBlock({
  product,
  size = "md",
}: {
  product: {
    priceCurrency: string | null;
    priceAmountCents: number | null;
    priceText: string | null;
    priceObservedAt: string | Date | null;
  };
  size?: "md" | "lg";
}) {
  const fullLabel = priceDisplayLabel(product);
  const current = hasCurrentUsdPrice(product);
  const checked = isHandCheckedPrice(product) && isPriceFresh(product);
  // A shorter chip ("Listed Sep 2023") so it stays on one line in narrow tiles; the full wording is on hover.
  const label = fullLabel?.replace(/^Listed price \((.+)\)$/, "Listed $1").replace(/^Checked on Amazon \((.+)\)$/, "Checked $1") ?? null;
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      <span
        className={
          current
            ? `font-bold text-[var(--color-text)] ${size === "lg" ? "text-xl" : "text-base"}`
            : "text-base font-semibold text-[var(--color-text-muted)]"
        }
      >
        {formatPrice(product)}
      </span>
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
