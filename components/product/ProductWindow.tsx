"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef } from "react";

/**
 * The product window from the design: product details over the ranked list, which stays in place
 * underneath. It is a real route (/products/[id], intercepted), so the URL can be shared and a
 * reload opens the full product page. Closing goes back, which also returns focus and scroll.
 * Keyboard: focus moves in on open, Tab stays inside, Escape closes.
 */
export function ProductWindow({ title, topLabel, children }: { title: string; topLabel: string; children: React.ReactNode }) {
  const router = useRouter();
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => router.back(), [router]);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const { overflow } = document.body.style;
    document.body.style.overflow = "hidden";

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close();
        return;
      }
      if (e.key !== "Tab" || !panelRef.current) return;
      const focusable = panelRef.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      opener?.focus?.({ preventScroll: true });
    };
  }, [close]);

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-2 sm:px-6 sm:py-10">
      <button
        type="button"
        tabIndex={-1}
        aria-hidden="true"
        onClick={close}
        className="absolute inset-0 border-0 bg-[rgba(30,26,34,.16)] backdrop-blur-[8px] cursor-default"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="glass relative w-full max-w-[940px] max-h-full overflow-auto rounded-[32px] bg-[rgba(251,249,242,.94)]"
      >
        <div className="sticky top-0 z-[2] flex justify-between items-center gap-4 py-3 sm:py-4 pr-3 sm:pr-5 pl-5 sm:pl-8 bg-[rgba(251,249,242,.86)] backdrop-blur-[20px] border-b border-[rgba(30,26,34,.06)]">
          <span className="mono text-[11px] truncate">{topLabel}</span>
          <button
            ref={closeRef}
            type="button"
            onClick={close}
            aria-label="Close product window"
            className="shrink-0 w-11 h-11 rounded-full bg-[rgba(30,26,34,.06)] inline-flex items-center justify-center hover:bg-[rgba(30,26,34,.12)]"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#1E1A22" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </div>
        <div className="px-5 sm:px-8 pt-6 pb-9">{children}</div>
      </div>
    </div>
  );
}
