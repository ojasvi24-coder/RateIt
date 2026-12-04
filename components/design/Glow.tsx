/* eslint-disable @next/next/no-img-element */
import type { CSSProperties } from "react";

/** Soft colored light behind glass panels. Purely decorative and hidden from assistive tech. */
export function Glow({ color, className, style }: { color: "violet" | "lemon" | "peach"; className?: string; style?: CSSProperties }) {
  const rgb = color === "violet" ? "174,154,255" : color === "lemon" ? "255,216,127" : "255,172,132";
  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute rounded-full ${className ?? ""}`}
      style={{ background: `radial-gradient(circle, rgba(${rgb},.9) 0%, rgba(${rgb},0) 68%)`, filter: "blur(40px)", opacity: 0.85, ...style }}
    />
  );
}

export type BlobName = "orange-violet" | "violet-blue" | "lemon-orange";

/** One of the three large painted stars from the brand kit, as a decorative background. */
export function StarBlob({ name, className, style }: { name: BlobName; className?: string; style?: CSSProperties }) {
  return (
    <img
      src={`/brand/star-${name}.webp`}
      alt=""
      aria-hidden="true"
      className={`pointer-events-none absolute select-none ${className ?? ""}`}
      style={{ opacity: 0.5, ...style }}
    />
  );
}
