export function HeadphonesIllustration({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 200 200"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id="hp-grad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="var(--color-primary)" />
          <stop offset="100%" stopColor="var(--color-blue)" />
        </linearGradient>
      </defs>
      <circle cx="100" cy="100" r="92" fill="var(--color-primary-bg)" />
      <g className="animate-float" style={{ transformOrigin: "100px 100px" }}>
        <path
          d="M55 100 a45 45 0 0 1 90 0"
          fill="none"
          stroke="url(#hp-grad)"
          strokeWidth="9"
          strokeLinecap="round"
        />
        <rect x="42" y="95" width="20" height="38" rx="8" fill="url(#hp-grad)" />
        <rect x="138" y="95" width="20" height="38" rx="8" fill="url(#hp-grad)" />
      </g>
    </svg>
  );
}
