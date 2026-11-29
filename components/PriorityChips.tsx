"use client";

import type { PriorityDefinition, PriorityKey } from "@/lib/types";

export function PriorityChips({
  priorities,
  selected,
  onToggle,
  max,
}: {
  priorities: PriorityDefinition[];
  selected: PriorityKey[];
  onToggle: (key: PriorityKey) => void;
  max: number;
}) {
  return (
    <ul className="flex flex-wrap gap-2" aria-label="Priorities">
      {priorities.map((priority) => {
        const isSelected = selected.includes(priority.key);
        const isDisabled = !isSelected && selected.length >= max;
        return (
          <li key={priority.key}>
            <button
              type="button"
              aria-pressed={isSelected}
              disabled={isDisabled}
              onClick={() => onToggle(priority.key)}
              className={`rounded-full border-2 px-4 py-2 text-sm font-semibold transition-colors duration-200 ${
                isSelected
                  ? "border-[var(--color-line)] bg-[var(--color-primary-bg)] text-[var(--color-primary-dark)] shadow-[var(--shadow-pop-sm)]"
                  : "border-[var(--color-border-strong)] text-[var(--color-text)] hover:border-[var(--color-line)]"
              } ${isDisabled ? "opacity-50 cursor-not-allowed" : ""}`}
            >
              {isSelected ? <span aria-hidden="true">{"✓ "}</span> : null}
              {priority.label}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
