/**
 * Link to the product's original listing (see app/go/[slug]/route.ts). It opens in a new
 * tab and says so for screen readers. The price shown on RateIt is the one recorded from the
 * source, so this is also how a shopper checks today's price.
 */
export function ShopButton({ productId, className = "", label = "See today's price on Amazon" }: { productId: string; className?: string; label?: string }) {
  return (
    <a
      href={`/go/${encodeURIComponent(productId)}`}
      target="_blank"
      rel="noopener noreferrer"
      title="Opens the original listing on Amazon in a new tab"
      className={`btn-pop bg-[var(--color-lime)] text-center text-[var(--color-ink)] px-4 py-2 text-sm leading-tight min-h-11 ${className}`}
    >
      {label}
      <svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true" focusable="false" className="ml-1.5">
        <path d="M11 3h6v6M17 3l-8 8M8 5H4v11h11v-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}
