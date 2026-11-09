"use client";

import { useCallback, useEffect, useState, useTransition } from "react";

const STORAGE_KEY = "rateit:saved-items";

function readSaved(): string[] {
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

function writeSaved(ids: string[]) {
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
  window.dispatchEvent(new CustomEvent("rateit:saved-items-changed"));
}

/**
 * Local, no-account saved items. Per the project brief: without an auth provider wired
 * up, this is the honest fallback (store ids in this browser only) with a documented path
 * to real accounts later, rather than building a fake login.
 */
export function useSavedItems() {
  const [savedIds, setSavedIds] = useState<string[]>([]);
  const [, startTransition] = useTransition();

  useEffect(() => {
    const sync = () => startTransition(() => setSavedIds(readSaved()));
    sync();
    window.addEventListener("rateit:saved-items-changed", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("rateit:saved-items-changed", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const toggleSaved = useCallback((productId: string) => {
    const current = readSaved();
    const next = current.includes(productId)
      ? current.filter((id) => id !== productId)
      : [...current, productId];
    writeSaved(next);
    setSavedIds(next);
  }, []);

  const isSaved = useCallback((productId: string) => savedIds.includes(productId), [savedIds]);

  return { savedIds, toggleSaved, isSaved };
}
