import type { ReactNode } from "react";

/**
 * A symbol for each product category, drawn as a sticker: an ink-outlined icon on a colored tile
 * with a hard offset shadow. Decorative (the category name sits beside it), so it is hidden from
 * assistive technology. An unknown category gets a plain star tag.
 */

const INK = "var(--color-ink)";
const W = "#ffffff";

const TILE: Record<string, string> = {
  electronics: "#c9b2ff",
  headphones: "var(--color-lime)",
  running_shoes: "#ffb4a6",
  home_kitchen: "#ffd978",
  beauty_personal_care: "#ffb3d6",
  clothing_accessories: "#a8ecd6",
  sports_fitness_outdoor: "#d6f58a",
  gaming_toys_hobbies: "#b9c4ff",
  tools_automotive_pet: "#ffc9a3",
};

const ICONS: Record<string, ReactNode> = {
  // laptop
  electronics: (
    <>
      <rect x="9" y="10" width="30" height="21" rx="3" fill={W} />
      <rect x="4" y="33" width="40" height="6" rx="3" fill={W} />
      <path d="M21 36h6" />
    </>
  ),
  // over-ear headphones
  headphones: (
    <>
      <path d="M10 28v-4a14 14 0 0 1 28 0v4" fill="none" />
      <rect x="6" y="27" width="9" height="14" rx="3.5" fill={W} />
      <rect x="33" y="27" width="9" height="14" rx="3.5" fill={W} />
    </>
  ),
  // sneaker
  running_shoes: (
    <>
      <path d="M5 35V23l9-3 6 7h12c6 0 11 4 11 8v0H5z" fill={W} />
      <path d="M5 35h38" />
      <path d="M17 24l3 3M22 22l3 4" />
    </>
  ),
  // cooking pot with steam
  home_kitchen: (
    <>
      <path d="M17 7c-2 2 2 4 0 6M25 6c-2 2 2 4 0 6M33 7c-2 2 2 4 0 6" fill="none" />
      <rect x="8" y="19" width="32" height="20" rx="4" fill={W} />
      <path d="M5 19h38M3 26h5M40 26h5" />
    </>
  ),
  // pump bottle
  beauty_personal_care: (
    <>
      <path d="M21 5h8M25 5v6M25 8h-5" fill="none" />
      <rect x="20" y="11" width="10" height="5" rx="1.5" fill={W} />
      <rect x="13" y="16" width="24" height="27" rx="7" fill={W} />
      <rect x="18" y="25" width="14" height="9" rx="2" fill="none" />
    </>
  ),
  // t-shirt
  clothing_accessories: (
    <path d="M17 8L5 14l5 9 5-3v21h20V20l5 3 5-9-12-6c-2 4-13 4-15 0z" fill={W} />
  ),
  // dumbbell
  sports_fitness_outdoor: (
    <>
      <rect x="3" y="18" width="6" height="12" rx="2" fill={W} />
      <rect x="9" y="13" width="7" height="22" rx="2.5" fill={W} />
      <rect x="32" y="13" width="7" height="22" rx="2.5" fill={W} />
      <rect x="39" y="18" width="6" height="12" rx="2" fill={W} />
      <rect x="16" y="22" width="16" height="4" fill={W} />
    </>
  ),
  // game controller
  gaming_toys_hobbies: (
    <>
      <path d="M13 15h22c6 0 9 8 9 16 0 5-4 6-7 3l-4-4H15l-4 4c-3 3-7 2-7-3 0-8 3-16 9-16z" fill={W} />
      <path d="M14 20v8M10 24h8" />
      <circle cx="33" cy="21" r="2" fill={INK} />
      <circle cx="38" cy="25" r="2" fill={INK} />
    </>
  ),
  // wrench
  tools_automotive_pet: (
    <path d="M31 5a10 10 0 0 0-9 14L6 35a4.5 4.5 0 0 0 7 7l16-16a10 10 0 0 0 14-9l-6 6-6-2-2-6 6-6z" fill={W} />
  ),
};

const FALLBACK = (
  <path d="M24 5l5 12 13 1-10 8 3 13-11-7-11 7 3-13-10-8 13-1z" fill={W} />
);

export function CategoryIcon({ category, className = "" }: { category: string; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center rounded-2xl border-2 border-[var(--color-ink)] shadow-[var(--shadow-pop-sm)] ${className}`}
      style={{ background: TILE[category] ?? "var(--color-primary-bg)" }}
    >
      <svg viewBox="0 0 48 48" className="h-[78%] w-[78%]" fill="none" stroke={INK} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" focusable="false">
        {ICONS[category] ?? FALLBACK}
      </svg>
    </span>
  );
}
