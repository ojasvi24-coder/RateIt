export function ShoeIllustration({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 200 200"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id="shoe-grad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="var(--color-primary)" />
          <stop offset="100%" stopColor="var(--color-blue)" />
        </linearGradient>
      </defs>
      <circle cx="100" cy="100" r="92" fill="var(--color-primary-bg)" />
      <g className="animate-float" style={{ transformOrigin: "100px 110px" }}>
        <path
          d="M45 130 q0 -40 30 -45 q15 -3 25 10 q10 -8 30 -4 q25 5 30 25 q3 14 -8 18 q-50 14 -95 10 q-14 -1 -12 -14 Z"
          fill="url(#shoe-grad)"
        />
        <path
          d="M55 118 q35 10 90 2"
          fill="none"
          stroke="var(--color-bg-raised)"
          strokeWidth="3"
          strokeLinecap="round"
          opacity="0.6"
        />
      </g>
    </svg>
  );
}
