/* eslint-disable @next/next/no-img-element */

/**
 * The RateIt mark from the 2026 brand kit (a soft painted star). Decorative: the wordmark beside
 * it names the site, so it is hidden from assistive technology.
 */
export function Logo({ className, size = 32 }: { className?: string; size?: number }) {
  return <img src="/brand/rateit-mark.webp" alt="" aria-hidden="true" width={size} height={size} className={className} style={{ width: size, height: size }} />;
}

/** The mark and the lowercase "rateit" wordmark together, as shown in the header and footer. */
export function Wordmark({ size = 34, textSize = 23 }: { size?: number; textSize?: number }) {
  return (
    <span className="inline-flex items-center gap-2">
      <Logo size={size} />
      <span className="font-display font-light tracking-[-0.01em] text-[var(--color-text)]" style={{ fontSize: textSize }}>
        rateit
      </span>
    </span>
  );
}
