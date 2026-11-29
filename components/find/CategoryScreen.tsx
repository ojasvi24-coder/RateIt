"use client";

import Link from "next/link";
import { Glow, StarBlob } from "@/components/design/Glow";
import { CATEGORY_ART, FALLBACK_ART } from "./categoryArt";
import type { CategoryOption } from "./types";

export function CategoryScreen({
  categories,
  notice,
  onPick,
}: {
  categories: CategoryOption[];
  notice: string | null;
  onPick: (category: CategoryOption) => void;
}) {
  return (
    <div className="relative">
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-[1400px] overflow-hidden">
        <StarBlob name="violet-blue" className="-right-[120px] -top-10 w-[620px] h-[620px]" style={{ transform: "rotate(14deg)" }} />
        <Glow color="lemon" className="-left-[140px] top-[380px] w-[560px] h-[560px]" />
        <Glow color="peach" className="right-[18%] top-[640px] w-[460px] h-[460px]" />
      </div>
      <div className="relative z-[2] max-w-[1080px] mx-auto px-4 sm:px-8 pt-6 sm:pt-10 pb-16 sm:pb-20 flex flex-col gap-7">
        <div className="flex flex-col gap-[18px]">
          <div className="mono">Category</div>
          <h1 className="m-0 text-[clamp(34px,4vw,52px)] font-extralight leading-[1.04] tracking-[-0.025em]">Start from what you&rsquo;re shopping for.</h1>
          {notice && (
            <p role="status" className="glass m-0 self-start max-w-[640px] rounded-3xl px-5 py-3 text-sm">
              {notice}
            </p>
          )}
        </div>
        {categories.length === 0 ? (
          <div className="glass rounded-[32px] p-10 text-center flex flex-col items-center gap-3">
            <p className="font-display font-light text-[28px] m-0">No products yet</p>
            <p className="m-0 max-w-md text-[15px] text-[var(--color-text-muted)]">
              RateIt only shows a product when it has a U.S. price in dollars, a working photo, and at least 5 detailed reviews. No product meets
              that bar right now.
            </p>
            <Link href="/feedback" className="btn-dark h-12 px-6 text-sm mt-2 hover:text-[var(--color-bg)]">
              Request a product
            </Link>
          </div>
        ) : (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(300px,100%),1fr))] gap-4 list-none p-0 m-0">
            {categories.map((c) => {
              const art = CATEGORY_ART[c.category] ?? FALLBACK_ART;
              return (
                <li key={c.category}>
                  <button
                    type="button"
                    onClick={() => onPick(c)}
                    className="glass card-interactive relative w-full overflow-hidden rounded-[26px] p-5 min-h-[112px] flex items-center gap-4 text-left"
                  >
                    <span className="relative shrink-0 w-14 h-14 rounded-[18px] inline-flex items-center justify-center bg-white/55 border border-white/85 overflow-hidden">
                      <span aria-hidden="true" className="absolute -inset-2.5 opacity-70 blur-[14px]" style={{ background: art.glow }} />
                      <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#1E1A22" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="relative">
                        <path d={art.icon} />
                      </svg>
                    </span>
                    <span className="flex flex-col gap-2.5">
                      <span className="font-display font-light text-[22px] leading-[1.15]">{c.label}</span>
                      <span className="self-start font-mono text-[11px] tracking-[.06em] uppercase text-[var(--color-text-muted)] bg-white/60 border border-white/90 rounded-full px-3 py-[5px]">
                        {c.count.toLocaleString("en-US")} product{c.count === 1 ? "" : "s"}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
