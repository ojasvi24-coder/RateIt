/** Original animated SVG for empty states: a gently bobbing box with a sparkle, reusing
 * the project's existing float animation plus a sparkle pulse, never a literal GIF. */
export function EmptyBoxIllustration({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={`animate-float ${className ?? ""}`} role="img" aria-label="Nothing here yet">
      <path d="M10 26 L32 16 L54 26 L54 48 L32 58 L10 48 Z" fill="var(--color-bg-sunken)" stroke="var(--color-border-strong)" strokeWidth="2" />
      <path d="M10 26 L32 36 L54 26" fill="none" stroke="var(--color-border-strong)" strokeWidth="2" />
      <path d="M32 36 L32 58" fill="none" stroke="var(--color-border-strong)" strokeWidth="2" />
      <path
        d="M47 10 L49 15 L54 17 L49 19 L47 24 L45 19 L40 17 L45 15 Z"
        className="animate-sparkle"
        fill="var(--color-mint)"
      />
    </svg>
  );
}
