/**
 * Link to the product's original listing (see app/go/[slug]/route.ts). It opens in a new
 * tab and says so for screen readers. The price shown on RateIt is the one recorded from the
 * source, so this is also how a shopper checks today's price.
 */
export function ShopButton({
  productId,
  className = "",
  label = "See today's price on Amazon",
  variant = "ghost",
}: {
  productId: string;
  className?: string;
  label?: string;
  variant?: "ghost" | "dark";
}) {
  return (
    <a
      href={`/go/${encodeURIComponent(productId)}`}
      target="_blank"
      rel="noopener noreferrer"
      title="Opens the original listing on Amazon in a new tab"
      className={`${variant === "dark" ? "btn-dark hover:text-[var(--color-bg)]" : "btn-ghost"} min-h-[46px] px-5 text-center text-sm leading-tight ${className}`}
    >
      {label}
      <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true" focusable="false">
        <path d="M7 17L17 7M9 7h8v8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}
