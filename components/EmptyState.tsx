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
    <div className="glass rounded-[32px] border-dashed! border-[rgba(30,26,34,.18)]! bg-white/40 px-6 py-12 sm:px-8 text-center flex flex-col items-center gap-3">
      {showIcon && <EmptyBoxIllustration className="w-14 h-14" />}
      <p className="font-display font-light text-[28px] leading-[1.15] text-[var(--color-text)]">{title}</p>
      <p className="text-[15px] leading-[1.6] text-[var(--color-text-muted)] max-w-md">{body}</p>
      {action && (
        <Link
          href={action.href}
          className="btn-dark mt-2 h-12 px-6 text-sm hover:text-[var(--color-bg)]"
        >
          {action.label}
        </Link>
      )}
    </div>
  );
}
