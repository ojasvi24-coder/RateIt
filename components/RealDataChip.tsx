/**
 * Shows the real retailer a product's data came from (e.g. "Amazon", "Walmart", "Best
 * Buy"). Every customer-facing product is real by construction (see
 * lib/matching/eligibility.ts), so this is no longer a fictional-vs-real distinction; it
 * tells a shopper which retailer to credit, now that multiple real sources coexist.
 */
export function RealDataChip({ source }: { source: string | null }) {
  if (!source) return null;
  return (
    <span
      className="badge badge-mint border-2 border-[var(--color-ink)] shadow-[var(--shadow-pop-sm)]"
      title={`Source: ${source}`}
    >
      <span aria-hidden="true">●</span>
      Source: {source}
    </span>
  );
}
