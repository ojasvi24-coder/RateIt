/**
 * The hand-drawn star glyph from the 2026 redesign. One shape, three fills: full (good fit),
 * half (trade-off) and outline (not stated). Always paired with a text label wherever it carries
 * meaning, so the fill is never the only signal (CLAUDE.md rule 6).
 */
export const STAR_PATH =
  "M8.1 1.7 L8.8 1.9 L9.5 2.5 L10.2 3.2 L10.7 3.9 L11.1 4.6 L11.4 5.2 L11.7 5.9 L11.9 6.4 L12.1 6.8 L12.5 6.8 L13.1 6.8 L13.7 6.6 L14.4 6.5 L15.2 6.5 L16.0 6.6 L16.9 6.7 L17.6 7.1 L17.7 7.7 L17.4 8.5 L16.9 9.2 L16.4 9.8 L15.9 10.4 L15.4 10.8 L15.2 11.2 L15.3 11.7 L15.6 12.2 L15.9 12.8 L16.1 13.5 L16.3 14.2 L16.4 14.9 L16.3 15.5 L15.8 15.9 L15.0 16.0 L14.3 16.0 L13.6 15.9 L13.0 15.8 L12.4 15.6 L11.8 15.4 L11.4 15.2 L10.9 15.1 L10.6 15.1 L10.2 15.3 L9.8 15.7 L9.4 16.2 L8.8 16.8 L8.2 17.3 L7.4 17.8 L6.6 18.3 L5.9 18.3 L5.4 17.8 L5.3 16.8 L5.3 15.9 L5.4 15.1 L5.6 14.3 L5.7 13.7 L5.5 13.3 L5.0 13.1 L4.3 12.9 L3.6 12.6 L3.0 12.2 L2.3 11.7 L1.8 11.1 L1.8 10.5 L2.3 9.9 L3.0 9.4 L3.7 9.0 L4.3 8.7 L5.0 8.5 L5.6 8.3 L6.1 8.2 L6.5 8.0 L6.6 7.6 L6.5 7.0 L6.5 6.3 L6.5 5.5 L6.6 4.7 L6.8 3.9 L7.1 3.0 L7.5 2.2Z";

const HALF_PATH =
  "M8.1 1.7 L8.8 1.9 L9.5 2.5 L10.0 3.0 L10.0 15.5 L9.8 15.7 L9.4 16.2 L8.8 16.8 L8.2 17.3 L7.4 17.8 L6.6 18.3 L5.9 18.3 L5.4 17.8 L5.3 16.8 L5.3 15.9 L5.4 15.1 L5.6 14.3 L5.7 13.7 L5.5 13.3 L5.0 13.1 L4.3 12.9 L3.6 12.6 L3.0 12.2 L2.3 11.7 L1.8 11.1 L1.8 10.5 L2.3 9.9 L3.0 9.4 L3.7 9.0 L4.3 8.7 L5.0 8.5 L5.6 8.3 L6.1 8.2 L6.5 8.0 L6.6 7.6 L6.5 7.0 L6.5 6.3 L6.5 5.5 L6.6 4.7 L6.8 3.9 L7.1 3.0 L7.5 2.2Z";

/** The four-point sparkle used as a small brand mark inside pills. */
export const SPARKLE_PATH = "M50 2 C53 38 62 47 98 50 C62 53 53 62 50 98 C47 62 38 53 2 50 C38 47 47 38 50 2Z";

export type StarFill = "full" | "half" | "empty";

export function Star({ fill = "full", size = 14, className }: { fill?: StarFill; size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true" focusable="false" className={className} style={{ flex: "0 0 auto" }}>
      {fill === "full" && <path fill="currentColor" d={STAR_PATH} />}
      {fill === "half" && <path fill="currentColor" d={HALF_PATH} />}
      {fill !== "full" && <path fill="none" stroke="currentColor" strokeWidth={1.4} d={STAR_PATH} />}
    </svg>
  );
}

export function Sparkle({ size = 14, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true" focusable="false" className={className}>
      <path fill="currentColor" d={SPARKLE_PATH} />
    </svg>
  );
}

/** A row of five stars for a 1 to 5 rating. The label is read out, the stars are not. */
export function StarRow({ value, size = 12 }: { value: number; size?: number }) {
  const rounded = Math.round(value * 2) / 2;
  return (
    <span className="inline-flex gap-0.5" role="img" aria-label={`${value} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} size={size} fill={rounded >= n ? "full" : rounded >= n - 0.5 ? "half" : "empty"} />
      ))}
    </span>
  );
}
