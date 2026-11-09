import Link from "next/link";
import { EmptyBoxIllustration } from "./illustrations/EmptyBoxIllustration";

export function EmptyState({
  title,
  body,
  action,
  showIcon = true,
}: {
  title: string;
  body: string;
  action?: { href: string; label: string };
  showIcon?: boolean;
}) {
  return (
    <div className="rounded-[var(--radius-card)] border border-dashed border-[var(--color-border)] p-8 text-center flex flex-col items-center gap-3">
      {showIcon && <EmptyBoxIllustration className="w-14 h-14" />}
      <p className="font-medium text-[var(--color-text)]">{title}</p>
      <p className="text-sm text-[var(--color-text-muted)] max-w-md">{body}</p>
      {action && (
        <Link
          href={action.href}
          className="mt-1 rounded-full border border-[var(--color-primary)] text-[var(--color-primary-dark)] px-4 py-2 text-sm font-medium"
        >
          {action.label}
        </Link>
      )}
    </div>
  );
}
