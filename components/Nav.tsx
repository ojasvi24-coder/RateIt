"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Wordmark } from "./Logo";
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
  // The Categories menu is open for the page it was opened on, so moving to another page closes
  // it with no effect needed. Choosing an item, clicking anywhere else, or pressing Escape
  // closes it at once.
  const [menuPath, setMenuPath] = useState<string | null>(null);
  const menuOpen = menuPath === pathname;
  const menuRef = useRef<HTMLDetailsElement>(null);
  const closeMenu = () => setMenuPath(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) setMenuPath(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuPath(null);
        menuRef.current?.querySelector("summary")?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);
  // Who is signed in, from a signed cookie: the request sends no database query.
  const [user, setUser] = useState<{ name: string } | null | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/auth/me")
      .then((res) => res.json())
      .then((data: { user: { name: string } | null }) => {
        if (!cancelled) setUser(data.user);
      })
      .catch(() => {
        if (!cancelled) setUser(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function signOut() {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => undefined);
    window.location.reload();
  }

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
    <header className="md:sticky top-0 z-40 w-full border-b-2 border-[var(--color-ink)] bg-[var(--color-bg)]/95 backdrop-blur supports-[backdrop-filter]:bg-[var(--color-bg)]/85">
      <nav
        aria-label="Primary"
        className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-3 px-4 py-3.5"
      >
        <Link
          href="/"
          aria-label="RateIt home"
          className="shrink-0 rounded-lg"
        >
          <Wordmark size={34} />
        </Link>
        <ul className="flex flex-wrap items-center gap-x-1 gap-y-1 text-sm">
          <li>
            <details
              ref={menuRef}
              open={menuOpen}
              onToggle={(event) => setMenuPath(event.currentTarget.open ? pathname : null)}
              className="group relative"
            >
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
              <div className="dropdown-pop absolute left-0 top-full mt-2 w-64 card p-2 flex flex-col gap-0.5 z-50">
                <Link
                  href="/find"
                  onClick={closeMenu}
                  className="rounded-md px-3 py-2 text-sm font-semibold text-[var(--color-primary-dark)] hover:bg-[var(--color-bg-sunken)]"
                >
                  All products
                </Link>
                {categories.map((cfg) => (
                  <Link
                    key={cfg.category}
                    href={`/find?category=${cfg.category}`}
                    onClick={closeMenu}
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
          {user === null && (
            <li>
              <Link
                href="/account"
                aria-current={pathname === "/account" ? "page" : undefined}
                className="rounded-full px-3.5 py-1.5 font-semibold border-2 border-[var(--color-ink)] bg-[var(--color-lime)] text-[var(--color-ink)] shadow-[var(--shadow-pop-sm)]"
              >
                Sign in
              </Link>
            </li>
          )}
          {user && (
            <li className="flex items-center gap-2 pl-1">
              <Link
                href="/account"
                title="Your account"
                className="flex items-center gap-2 rounded-full border-2 border-[var(--color-ink)] bg-[var(--color-bg-raised)] pl-1 pr-3 py-1 font-semibold text-[var(--color-text)]"
              >
                <span aria-hidden="true" className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-[var(--color-ink)] bg-[var(--color-hotpink)] text-sm font-bold text-[var(--color-ink)]">
                  {user.name.trim().charAt(0).toUpperCase()}
                </span>
                <span className="max-w-[10rem] truncate">Hi, {user.name}</span>
              </Link>
              <button type="button" onClick={signOut} className="text-sm underline text-[var(--color-text-muted)] hover:text-[var(--color-primary-dark)]">
                Sign out
              </button>
            </li>
          )}
        </ul>
      </nav>
    </header>
  );
}
