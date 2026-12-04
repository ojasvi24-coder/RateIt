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
      className="inline-flex items-center gap-1.5 self-start rounded-full bg-white/65 px-2.5 py-1 font-mono text-[10px] uppercase tracking-[.06em] text-[var(--color-text-muted)]"
      title={`Source: ${source}`}
    >
      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[#FF8759]" />
      Source: {source}
    </span>
  );
}
