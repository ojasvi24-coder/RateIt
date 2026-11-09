import type { CategoryId, Conflict } from "@/lib/types";
import { getCategoryConfig } from "@/lib/matching/categories";

export function ConflictPanel({
  conflicts,
  category,
}: {
  conflicts: Conflict[];
  category: CategoryId;
}) {
  if (conflicts.length === 0) return null;
  const categoryConfig = getCategoryConfig(category);

  return (
    <section aria-labelledby="conflicts-heading" className="flex flex-col gap-4">
      <h2 id="conflicts-heading" className="text-2xl font-serif-heading">
        Where reviews disagree
      </h2>
      <ul className="flex flex-col gap-4">
        {conflicts.map((conflict) => {
          const def = categoryConfig.priorities.find((p) => p.attribute === conflict.attribute);
          return (
            <li
              key={conflict.attribute}
              className="rounded-lg border border-[var(--color-gold)] bg-[var(--color-gold-bg)] p-4"
            >
              <p className="font-medium text-[var(--color-text)]">
                <span aria-hidden="true">{"⇆"}</span> {def?.label ?? conflict.attribute}
              </p>
              <p className="mt-1 text-sm text-[var(--color-text)]">{conflict.summary}</p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
