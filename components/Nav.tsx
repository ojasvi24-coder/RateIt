"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Logo } from "./Logo";
import type { PopulatedCategory } from "@/lib/catalogStats";

const links = [
  { href: "/ask", label: "Ask RateIt" },
  { href: "/compare", label: "Compare" },
  { href: "/saved", label: "Saved" },
  { href: "/how-it-works", label: "How it works" },
  { href: "/trust", label: "Trust" },
];

export function Nav() {
  const pathname = usePathname();
  const [categories, setCategories] = useState<PopulatedCategory[]>([]);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/categories")
      .then((res) => res.json())
      .then((data: { categories: PopulatedCategory[] }) => {
        if (!cancelled) setCategories(data.categories);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <header className="sticky top-0 z-40 w-full border-b-2 border-[var(--color-ink)] bg-[var(--color-bg)]/95 backdrop-blur supports-[backdrop-filter]:bg-[var(--color-bg)]/85">
      <nav
        aria-label="Primary"
        className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-3 px-4 py-3.5"
      >
        <Link
          href="/"
          className="flex items-center gap-2 text-lg font-serif-heading text-[var(--color-text)] shrink-0"
        >
          <Logo className="text-[var(--color-primary)]" size={24} />
          RateIt
        </Link>
        <ul className="flex flex-wrap items-center gap-x-1 gap-y-1 text-sm">
          <li>
            <details className="group relative">
              <summary
                aria-current={pathname.startsWith("/find") ? "page" : undefined}
                className={`list-none cursor-pointer rounded-full px-3 py-1.5 font-semibold transition-colors border-2 ${
                  pathname.startsWith("/find")
                    ? "border-[var(--color-ink)] bg-[var(--color-primary-bg)] text-[var(--color-primary-dark)]"
                    : "border-transparent text-[var(--color-text-muted)] hover:border-[var(--color-ink)] hover:text-[var(--color-primary-dark)]"
                }`}
              >
                Categories
              </summary>
              <div className="absolute left-0 top-full mt-2 w-64 card p-2 flex flex-col gap-0.5 z-50">
                <Link
                  href="/find"
                  className="rounded-md px-3 py-2 text-sm font-semibold text-[var(--color-primary-dark)] hover:bg-[var(--color-bg-sunken)]"
                >
                  All products
                </Link>
                {categories.map((cfg) => (
                  <Link
                    key={cfg.category}
                    href={`/find?category=${cfg.category}`}
                    className="rounded-md px-3 py-2 text-sm text-[var(--color-text)] hover:bg-[var(--color-bg-sunken)]"
                  >
                    {cfg.label}
                  </Link>
                ))}
              </div>
            </details>
          </li>
          {links.map((link) => {
            const isActive = pathname === link.href || pathname.startsWith(`${link.href}/`);
            return (
              <li key={link.href}>
                <Link
                  href={link.href}
                  aria-current={isActive ? "page" : undefined}
                  className={`rounded-full px-3 py-1.5 font-semibold transition-colors border-2 ${
                    isActive
                      ? "border-[var(--color-ink)] bg-[var(--color-primary-bg)] text-[var(--color-primary-dark)]"
                      : "border-transparent text-[var(--color-text-muted)] hover:border-[var(--color-ink)] hover:text-[var(--color-primary-dark)]"
                  }`}
                >
                  {link.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </header>
  );
}
