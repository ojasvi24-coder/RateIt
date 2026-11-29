"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Wordmark } from "./Logo";
import { useCompareSelection } from "@/lib/compareSelection";

const TAB = "inline-flex items-center gap-2 h-[34px] px-3 sm:px-[18px] rounded-full text-sm whitespace-nowrap transition-colors";
const TAB_ON = "bg-[var(--color-ink)] text-[var(--color-bg)] hover:text-[var(--color-bg)]";
const TAB_OFF = "text-[var(--color-text)] hover:text-[var(--color-primary)]";

function Tabs({ fallback = false }: { fallback?: boolean }) {
  const pathname = usePathname();
  const { ids } = useCompareSelection();
  return fallback ? <TabsView pathname={pathname} view={null} count={ids.length} /> : <TabsWithParams pathname={pathname} count={ids.length} />;
}

function TabsWithParams({ pathname, count }: { pathname: string; count: number }) {
  const params = useSearchParams();
  return <TabsView pathname={pathname} view={params.get("view")} count={count} />;
}

function TabsView({ pathname, view, count }: { pathname: string; view: string | null; count: number }) {
  // /find is one flow with two ways in: typing (Ask) or picking a category. The flow writes
  // ?view=category into the URL while the shopper is on the category side, so the tab follows.
  const onFind = pathname === "/find";
  const tabs = [
    { href: "/find", label: "Ask", active: onFind && view !== "category" },
    { href: "/find?view=category", label: "Category", active: onFind && view === "category" },
    { href: "/compare", label: "Compare", active: pathname.startsWith("/compare"), count },
    { href: "/saved", label: "Saved", active: pathname.startsWith("/saved") },
  ];
  return (
    <ul className="glass flex gap-1 p-[5px] rounded-full">
      {tabs.map((tab) => (
        <li key={tab.label}>
          <Link href={tab.href} aria-current={tab.active ? "page" : undefined} className={`${TAB} ${tab.active ? TAB_ON : TAB_OFF}`}>
            {tab.label}
            {tab.count !== undefined && (
              <span
                className={`font-mono text-[11px] rounded-full px-2 py-0.5 ${tab.active ? "bg-[rgba(251,249,242,.2)]" : "bg-[rgba(30,26,34,.08)]"}`}
                aria-label={`${tab.count} selected`}
              >
                {tab.count}
              </span>
            )}
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function Nav() {
  const pathname = usePathname();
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

  return (
    <header className="sticky top-0 z-40 w-full border-b border-[rgba(30,26,34,.06)] bg-[rgba(251,249,242,.78)] backdrop-blur-[20px] backdrop-saturate-150">
      <nav
        aria-label="Main"
        className="max-w-[1280px] mx-auto px-4 sm:px-8 py-2 sm:py-2.5 flex flex-wrap md:grid md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-x-6 gap-y-2"
      >
        <Link href="/" aria-label="RateIt home" className="flex items-center rounded-full">
          <Wordmark size={30} textSize={21} />
        </Link>
        <div className="order-last w-full flex justify-center md:order-none md:w-auto">
          <Suspense fallback={<Tabs fallback />}>
            <Tabs />
          </Suspense>
        </div>
        <div className="ml-auto md:ml-0 flex items-center justify-end gap-3">
          {user === null && (
            <Link
              href="/account"
              aria-current={pathname === "/account" ? "page" : undefined}
              className="btn-dark h-[38px] px-5 text-sm hover:text-[var(--color-bg)]"
            >
              Sign in
            </Link>
          )}
          {user && (
            <>
              <Link
                href="/account"
                title="Your account"
                className="glass flex items-center gap-2 rounded-full pl-1 pr-3 py-1 text-sm text-[var(--color-text)]"
              >
                <span aria-hidden="true" className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--color-ink)] text-[var(--color-bg)] text-sm">
                  {user.name.trim().charAt(0).toUpperCase()}
                </span>
                <span className="max-w-[8rem] truncate">Hi, {user.name}</span>
              </Link>
              <button type="button" onClick={signOut} className="text-sm underline text-[var(--color-text-muted)] hover:text-[var(--color-primary)]">
                Sign out
              </button>
            </>
          )}
        </div>
      </nav>
    </header>
  );
}
