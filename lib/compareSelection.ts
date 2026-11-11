"use client";

import { useCallback, useEffect, useState, useTransition } from "react";

const STORAGE_KEY = "rateit:compare-selection";
// Matches the comparison page's own display limit (CompareView, MAX_COMPARE): comparing
// more than 3 products at once stops being readable as a side-by-side table.
const MAX_COMPARE = 3;

function readSelection(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

function writeSelection(ids: string[]) {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
  window.dispatchEvent(new CustomEvent("rateit:compare-selection-changed"));
}

/**
 * Local-only "products to compare" tray, the same honest no-account pattern as
 * lib/savedItems.ts. Lets a shopper pick products while browsing /find, then jump into
 * /compare with that exact set.
 */
export function useCompareSelection() {
  const [ids, setIds] = useState<string[]>([]);
  const [, startTransition] = useTransition();

  useEffect(() => {
    const sync = () => startTransition(() => setIds(readSelection()));
    sync();
    window.addEventListener("rateit:compare-selection-changed", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("rateit:compare-selection-changed", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const toggle = useCallback((productId: string) => {
    const current = readSelection();
    let next: string[];
    if (current.includes(productId)) {
      next = current.filter((id) => id !== productId);
    } else if (current.length >= MAX_COMPARE) {
      return;
    } else {
      next = [...current, productId];
    }
    writeSelection(next);
    setIds(next);
  }, []);

  const clear = useCallback(() => {
    writeSelection([]);
    setIds([]);
  }, []);

  const isSelected = useCallback((productId: string) => ids.includes(productId), [ids]);

  return { ids, toggle, clear, isSelected, max: MAX_COMPARE };
}
