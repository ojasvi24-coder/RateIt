"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

const SUGGESTED = [
  "Best headphones under $200 for studying",
  "Noise cancelling headphones for 12 hour flights",
  "Marathon training shoe for wide feet",
  "Trail running shoes with good grip in the wet",
  "Find a compact blender for smoothies",
];

export function HeroSearch() {
  const router = useRouter();
  const [query, setQuery] = useState("");

  const go = (value: string) => {
    const trimmed = value.trim();
    if (!trimmed) return;
    router.push(`/ask?q=${encodeURIComponent(trimmed)}`);
  };

  return (
    <div className="flex flex-col gap-3 w-full">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          go(query);
        }}
        className="flex flex-col sm:flex-row gap-2 w-full"
      >
        <label htmlFor="home-search" className="sr-only">
          Search by product name or describe what you need
        </label>
        <input
          id="home-search"
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search a product, or describe what you need..."
          className="flex-1 rounded-full border border-[var(--color-border)] bg-[var(--color-bg-raised)] px-5 py-4 text-base shadow-[var(--shadow-card)] focus-visible:outline-3"
        />
        <button
          type="submit"
          className="rounded-full bg-[var(--color-primary-dark)] text-white px-7 py-4 text-sm font-semibold whitespace-nowrap"
        >
          Search
        </button>
      </form>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-[var(--color-text-muted)]">Try:</span>
        {SUGGESTED.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => go(s)}
            className="chip text-[var(--color-text-muted)] hover:border-[var(--color-primary)] hover:text-[var(--color-primary-dark)] bg-[var(--color-bg-raised)]"
          >
            {s}
          </button>
        ))}
      </div>
    </div>
  );
}
