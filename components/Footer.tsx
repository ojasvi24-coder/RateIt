import Link from "next/link";

export function Footer() {
  return (
    <footer className="w-full border-t border-[var(--color-border)] mt-16">
      <div className="max-w-5xl mx-auto px-4 py-8 text-sm text-[var(--color-text-muted)] flex flex-col sm:flex-row sm:justify-between gap-4">
        <p>
          RateIt is a UC Berkeley ENGIN 183C class project. Most product and review data
          shown is illustrative sample data, not real; any real, imported data is labeled
          where it appears, with its own source.
        </p>
        <ul className="flex flex-wrap gap-4">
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
