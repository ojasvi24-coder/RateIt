const PALETTE = [
  { fg: "var(--color-primary)", bg: "var(--color-primary-bg)" },
  { fg: "var(--color-coral)", bg: "var(--color-coral-bg)" },
  { fg: "var(--color-sunshine)", bg: "var(--color-sunshine-bg)" },
  { fg: "var(--color-mint)", bg: "var(--color-mint-bg)" },
];

function paletteFor(category: string) {
  let hash = 0;
  for (let i = 0; i < category.length; i++) hash = (hash * 31 + category.charCodeAt(i)) >>> 0;
  return PALETTE[hash % PALETTE.length];
}

/**
 * Generic placeholder illustration for any category that does not have a bespoke SVG
 * (headphones, running shoes). A labeled box/tag shape, not a stand-in for a real photo.
 */
export function GenericProductIllustration({
  category,
  className,
}: {
  category: string;
  className?: string;
}) {
  const { fg, bg } = paletteFor(category);
  return (
    <svg
      viewBox="0 0 64 64"
      className={className}
      role="img"
      aria-label="Placeholder product illustration"
    >
      <rect x="6" y="14" width="52" height="40" rx="8" fill={bg} stroke={fg} strokeWidth="2" />
      <path d="M22 14 L22 6 Q22 3 25 3 L39 3 Q42 3 42 6 L42 14" fill="none" stroke={fg} strokeWidth="2" />
      <circle cx="32" cy="34" r="9" fill="none" stroke={fg} strokeWidth="2" />
      <path d="M28 34 L32 38 L38 30" fill="none" stroke={fg} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
