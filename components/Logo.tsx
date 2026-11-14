/**
 * The RateIt mark: one bold four-point sparkle filled with the brand's purple-to-magenta gradient,
 * and a small pink one that twinkles. No outline, so it stays clean at any size. It is decorative
 * (the wordmark beside it names the site), so it is hidden from assistive technology.
 * app/icon.svg is the same artwork.
 */
export function Logo({ className, size = 32 }: { className?: string; size?: number }) {
  return (
    <svg viewBox="0 0 44 44" width={size} height={size} className={className} aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="logo-gradient" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#6d3cf5" />
          <stop offset="1" stopColor="#c026d3" />
        </linearGradient>
      </defs>
      <path d="M20 4C21.6 14.8 27.2 20.4 38 22C27.2 23.6 21.6 29.2 20 40C18.4 29.2 12.8 23.6 2 22C12.8 20.4 18.4 14.8 20 4Z" fill="url(#logo-gradient)" />
      <path className="logo-twinkle" d="M36 2C36.7 6.6 38.9 8.8 43.5 9.5C38.9 10.2 36.7 12.4 36 17C35.3 12.4 33.1 10.2 28.5 9.5C33.1 8.8 35.3 6.6 36 2Z" fill="#ff5ea8" />
    </svg>
  );
}

/** The mark and wordmark together, as shown in the header: "RateIt" in gradient brush cursive. */
export function Wordmark({ size = 34 }: { size?: number }) {
  return (
    <span className="logo-lockup inline-flex items-center gap-2">
      <Logo size={size} className="logo-mark" />
      <span className="logo-script">RateIt</span>
    </span>
  );
}
