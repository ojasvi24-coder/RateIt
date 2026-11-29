import Link from "next/link";
import { Wordmark } from "./Logo";

export function Footer() {
  return (
    <footer className="relative z-[2] w-full border-t border-[var(--color-border)] bg-[rgba(251,249,242,.72)] backdrop-blur-[20px]">
      <div className="max-w-[1280px] mx-auto px-4 sm:px-8 pt-7 pb-4 flex flex-wrap justify-between gap-8">
        <p className="m-0 flex-[1_1_520px] max-w-[760px] text-sm leading-[1.65] text-[var(--color-text-muted)]">
          RateIt matches real review experiences to your own priorities. Every product shown has verified U.S. availability;
          every review and photo carries its own source, linked where the source allows it.
        </p>
        <nav aria-label="Footer" className="flex-[0_0_auto] flex flex-col gap-2.5 text-sm font-medium">
          <Link href="/trust">Trust and sources</Link>
          <div className="flex flex-wrap gap-x-7 gap-y-3">
            <Link href="/how-it-works">How it works</Link>
            <Link href="/ask">Ask the AI assistant</Link>
          </div>
          <div className="flex flex-wrap gap-x-7 gap-y-3">
            <Link href="/feedback">Give feedback</Link>
            <Link href="/about">About</Link>
          </div>
        </nav>
      </div>
      <div className="max-w-[1280px] mx-auto px-4 sm:px-8 pb-6 flex items-center gap-2.5">
        <Wordmark size={22} textSize={17} />
        <span className="mono ml-2.5 text-[11px]">© 2026 · Berkeley, CA</span>
      </div>
    </footer>
  );
}
