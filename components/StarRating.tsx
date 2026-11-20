/**
 * Star rating with the number beside it, so the rating is never conveyed by the stars (color and
 * shape) alone. `value` is this site's own average out of 5, `count` the reviews on file.
 */
export function StarRating({ value, count, className = "" }: { value: number | null | undefined; count?: number | null; className?: string }) {
  if (value == null) {
    return <span className={`text-xs text-[var(--color-text-muted)] ${className}`}>Not enough ratings yet</span>;
  }
  const percent = Math.max(0, Math.min(100, (value / 5) * 100));
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs ${className}`}>
      <span role="img" aria-label={`${value.toFixed(1)} out of 5 stars`} className="relative inline-block whitespace-nowrap text-sm leading-none tracking-tight">
        <span aria-hidden="true" className="text-[var(--color-border-strong)]">
          ★★★★★
        </span>
        <span aria-hidden="true" className="absolute inset-y-0 left-0 overflow-hidden whitespace-nowrap text-[var(--color-sunshine)]" style={{ width: `${percent}%` }}>
          ★★★★★
        </span>
      </span>
      <span className="font-semibold text-[var(--color-text)]">{value.toFixed(1)}</span>
      {count != null && <span className="text-[var(--color-text-muted)]">({count.toLocaleString("en-US")})</span>}
    </span>
  );
}
