import Link from "next/link";

export function Footer() {
  return (
    <footer className="w-full border-t-2 border-[var(--color-ink)] mt-16">
      <div className="max-w-5xl mx-auto px-4 py-8 text-sm text-[var(--color-text-muted)] flex flex-col sm:flex-row sm:justify-between gap-4">
        <p>
          RateIt matches real review experiences to your own priorities. Every product
          shown has verified U.S. availability; every review and photo carries its own
          source, linked where the source allows it.
        </p>
        <ul className="flex flex-wrap gap-4 font-semibold">
          <li>
            <Link href="/trust" className="hover:text-[var(--color-primary)]">
              Trust and sources
            </Link>
          </li>
          <li>
            <Link href="/feedback" className="hover:text-[var(--color-primary)]">
              Give feedback
            </Link>
          </li>
          <li>
            <Link href="/about" className="hover:text-[var(--color-primary)]">
              About
            </Link>
          </li>
        </ul>
      </div>
    </footer>
  );
}
