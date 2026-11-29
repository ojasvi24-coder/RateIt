/* eslint-disable @next/next/no-img-element */
import { Glow } from "@/components/design/Glow";
import { Sparkle, Star } from "@/components/design/Star";

const POINTS = [
  ["Your priorities, remembered.", "Pick what matters once, like comfort or battery, and carry it to the stores you shop on."],
  ["Fit at a glance.", "See Good fit, Trade-off or Not stated for those priorities right on the product page."],
  ["Back to the sources.", "Every line would link to the reviews it came from, just like on RateIt."],
] as const;

const SKETCH = [
  { label: "Priority one", text: "Good fit", fill: "full" as const, bg: "rgba(255,190,140,.35)", border: "rgba(255,170,120,.5)" },
  { label: "Priority two", text: "Trade-off", fill: "half" as const, bg: "rgba(180,160,255,.25)", border: "rgba(160,140,250,.45)" },
  { label: "Priority three", text: "Not stated", fill: "empty" as const, bg: "transparent", border: "rgba(30,26,34,.2)" },
];

/**
 * "Coming soon" section for a browser extension that does not exist yet. Labeled as an idea, with
 * a concept sketch that says it is not a real screen, product, review or rating.
 */
export function ExtensionTeaser() {
  return (
    <section id="browser" aria-labelledby="browser-heading" className="relative px-4 sm:px-8 pb-16 sm:pb-20">
      <div className="relative max-w-[1176px] mx-auto rounded-[40px] overflow-hidden bg-[#F3F0F6]">
        <Glow color="violet" className="-right-[120px] -top-[140px] w-[620px] h-[620px]" />
        <Glow color="peach" className="left-[30%] -bottom-[260px] w-[560px] h-[560px]" />
        <div className="relative flex flex-wrap gap-12 items-center px-5 py-8 sm:px-10 sm:py-10">
          <div className="flex-[1_1_420px] min-w-0 flex flex-col gap-4">
            <span className="glass self-start inline-flex items-center gap-2 rounded-full px-4 py-2 text-[13px] font-medium">
              <Sparkle size={13} />
              Coming soon
            </span>
            <h2 id="browser-heading" className="m-0 text-[clamp(32px,3.2vw,44px)] font-extralight leading-[1.05] tracking-[-0.02em]">
              RateIt for your browser
            </h2>
            <p className="m-0 text-base leading-[1.65] text-[var(--color-text-muted)]">
              We are sketching a browser extension that would bring RateIt to the store page you are already on, so you can see how reviews fit
              your priorities without leaving the tab.
            </p>
            <ul className="m-0 p-0 list-none flex flex-col gap-3.5">
              {POINTS.map(([title, body]) => (
                <li key={title} className="flex gap-3.5 items-start">
                  <span className="shrink-0 w-[30px] h-[30px] rounded-full bg-white/70 border border-white/95 inline-flex items-center justify-center mt-px">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#1E1A22" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M5 12l5 5 9-10" />
                    </svg>
                  </span>
                  <span className="text-[15px] leading-[1.6] text-[#3E3844]">
                    <strong className="font-medium text-[var(--color-text)]">{title}</strong> {body}
                  </span>
                </li>
              ))}
            </ul>
            <div className="rounded-[22px] border border-dashed border-[rgba(30,26,34,.28)] bg-white/45 px-5 py-4 text-sm leading-[1.6] text-[#3E3844]">
              <strong className="font-medium text-[var(--color-text)]">Where this stands:</strong> it is an idea, not a product. Nothing can be
              installed yet and there is no release date. RateIt works fully in your browser as a website today.
            </div>
          </div>

          <figure className="flex-[1_1_460px] min-w-0 m-0 flex flex-col gap-3">
            <div className="glass rounded-[28px] overflow-hidden bg-white/50" role="img" aria-label="Concept sketch of RateIt as a browser side panel">
              <div className="flex items-center gap-3 px-[18px] py-3.5 border-b border-[rgba(30,26,34,.08)]" aria-hidden="true">
                <span className="flex gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-[rgba(30,26,34,.18)]" />
                  <span className="w-2.5 h-2.5 rounded-full bg-[rgba(30,26,34,.18)]" />
                  <span className="w-2.5 h-2.5 rounded-full bg-[rgba(30,26,34,.18)]" />
                </span>
                <span className="flex-1 min-w-0 rounded-full bg-white/70 px-3.5 py-2 font-mono text-[11px] tracking-[.04em] text-[var(--color-text-soft)] truncate">
                  a store&rsquo;s product page
                </span>
                <span className="w-[34px] h-[34px] rounded-xl bg-white/80 border border-white/95 inline-flex items-center justify-center">
                  <img src="/brand/star-orange-violet.webp" alt="" className="w-6 h-6" />
                </span>
              </div>
              <div className="flex gap-4 p-[18px]" aria-hidden="true">
                <div className="hidden sm:flex flex-1 min-w-0 flex-col gap-2.5">
                  <div className="h-[130px] rounded-[18px] bg-white/55" />
                  <div className="h-2.5 w-4/5 rounded-full bg-[rgba(30,26,34,.08)]" />
                  <div className="h-2.5 w-[55%] rounded-full bg-[rgba(30,26,34,.08)]" />
                  <div className="h-[34px] w-[46%] rounded-full bg-[rgba(30,26,34,.08)] mt-1.5" />
                </div>
                <div className="flex-1 sm:flex-[0_0_210px] rounded-[22px] bg-white/70 border border-white/95 p-4 flex flex-col gap-2.5">
                  <span className="flex items-center gap-2 font-display font-light text-[19px]">
                    <img src="/brand/star-orange-violet.webp" alt="" className="w-5 h-5" />
                    Fit for you
                  </span>
                  {SKETCH.map((row) => (
                    <div key={row.label} className="rounded-[18px] bg-white/55 border border-white/90 px-4 py-3.5 flex flex-col gap-2.5">
                      <span className="text-sm font-medium">{row.label}</span>
                      <span
                        className="self-start inline-flex items-center gap-1.5 rounded-full px-3 py-[5px] text-xs"
                        style={{ background: row.bg, border: `1px solid ${row.border}` }}
                      >
                        <Star fill={row.fill} size={12} />
                        {row.text}
                      </span>
                    </div>
                  ))}
                  <span className="text-xs underline underline-offset-[3px]">See the reviews</span>
                </div>
              </div>
            </div>
            <figcaption className="text-[13px] text-[var(--color-text-soft)]">Concept sketch only. Not a real screen, product, review or rating.</figcaption>
          </figure>
        </div>
      </div>
    </section>
  );
}
