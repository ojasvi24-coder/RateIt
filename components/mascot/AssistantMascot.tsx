"use client";

import { StarMascotIcon } from "./StarMascotIcon";

/** Waves with a sparkle while the AI assistant is thinking; stays still otherwise. */
export function AssistantMascot({ active, className }: { active: boolean; className?: string }) {
  return (
    <span className={`relative inline-block ${className ?? ""}`} aria-hidden="true">
      <span className={active ? "mascot-wave inline-block" : "inline-block"}>
        <StarMascotIcon className="w-10 h-10" />
      </span>
      {active && (
        <span
          className="animate-sparkle absolute -top-1 -right-1 text-[var(--color-mint)] text-xs"
          aria-hidden="true"
        >
          ✦
        </span>
      )}
    </span>
  );
}
