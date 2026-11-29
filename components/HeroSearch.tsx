"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/**
 * The home page's "What are you shopping for?" box. It hands the words to /find, which matches
 * them to a category and its priorities with plain rules (no AI), then asks the follow-up
 * questions one at a time.
 */
export function HeroSearch({
  id = "hero-ask",
  placeholder = "What are you shopping for?",
  buttonLabel = "Ask RateIt",
}: {
  id?: string;
  placeholder?: string;
  buttonLabel?: string;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const trimmed = query.trim();
        router.push(trimmed ? `/find?q=${encodeURIComponent(trimmed)}` : "/find");
      }}
      className="glass flex items-center gap-3 rounded-full bg-[rgba(255,255,255,.62)] py-2 pr-2 pl-5 sm:pl-6 has-[input:focus-visible]:outline has-[input:focus-visible]:outline-[3px] has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-[var(--color-primary)]"
      role="search"
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#5F5866" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true" className="shrink-0">
        <circle cx="11" cy="11" r="6" />
        <path d="M20 20l-4.5-4.5" />
      </svg>
      <label htmlFor={id} className="sr-only">
        {placeholder}
      </label>
      <input
        id={id}
        type="text"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={placeholder}
        autoComplete="off"
        className="h-12 min-w-0 flex-1 border-0 bg-transparent text-base text-[var(--color-text)] outline-none placeholder:text-[var(--color-text-soft)] focus-visible:outline-none"
      />
      <button type="submit" className="btn-dark h-12 shrink-0 px-4 sm:px-[22px] text-[15px]">
        {buttonLabel}
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M5 12h14M13 6l6 6-6 6" />
        </svg>
      </button>
    </form>
  );
}
