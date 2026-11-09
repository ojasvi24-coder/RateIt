"use client";

import { useEffect, useState } from "react";
import { StarMascotIcon } from "./StarMascotIcon";

/**
 * Mounted once near the root. Listens for "rateit:product-saved" (dispatched only when a
 * product transitions to saved, not on unsave; see SaveButton) and shows a brief toast with
 * the mascot's celebratory bounce, then removes itself. Decorative only: aria-hidden, and
 * never overlaps page content since it is a small fixed corner toast.
 */
export function SaveCelebration() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    let timeout: ReturnType<typeof setTimeout>;
    const onSaved = () => {
      setVisible(true);
      clearTimeout(timeout);
      timeout = setTimeout(() => setVisible(false), 1400);
    };
    window.addEventListener("rateit:product-saved", onSaved);
    return () => {
      window.removeEventListener("rateit:product-saved", onSaved);
      clearTimeout(timeout);
    };
  }, []);

  if (!visible) return null;

  return (
    <div
      aria-hidden="true"
      className="fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-full bg-[var(--color-bg-raised)] border border-[var(--color-border)] shadow-[var(--shadow-raised)] px-4 py-2"
    >
      <span className="mascot-bounce-save inline-block">
        <StarMascotIcon className="w-8 h-8" />
      </span>
      <span className="text-sm font-medium text-[var(--color-text)]">Saved!</span>
    </div>
  );
}
