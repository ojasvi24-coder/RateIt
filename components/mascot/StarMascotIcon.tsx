/**
 * Original SVG star mascot, no external image. Kept as one plain shape + face so CSS
 * transforms (jump, wave, bounce) stay crisp at any size.
 */
export function StarMascotIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} role="img" aria-label="RateIt star mascot">
      <path
        d="M32 3 L40.5 23 L62 25.5 L46 40.5 L50.5 61.5 L32 50.5 L13.5 61.5 L18 40.5 L2 25.5 L23.5 23 Z"
        fill="var(--color-sunshine)"
        stroke="#9a6c00"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <circle cx="25.5" cy="33" r="2.6" fill="#221c35" />
      <circle cx="38.5" cy="33" r="2.6" fill="#221c35" />
      <path
        d="M24.5 40 Q32 46 39.5 40"
        fill="none"
        stroke="#221c35"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
    </svg>
  );
}
