import Link from "next/link";

export default function NotFound() {
  return (
    <div className="max-w-xl mx-auto px-4 py-20 text-center flex flex-col items-center gap-4">
      <h1 className="text-3xl font-serif-heading">Page not found</h1>
      <p className="text-[var(--color-text-muted)]">
        We could not find that page. It may have moved, or the link may be out of date.
      </p>
      <Link
        href="/find"
        className="rounded-full bg-[var(--color-ink)] text-[var(--color-bg)] px-6 py-3 text-sm font-medium"
      >
        Find what fits you
      </Link>
    </div>
  );
}
