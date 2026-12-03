import Link from "next/link";
import { HeroSearch } from "@/components/HeroSearch";
import { ProductPhoto } from "@/components/ProductPhoto";
import { FitBadge } from "@/components/FitBadge";
import { ExtensionTeaser } from "@/components/ExtensionTeaser";
import { Glow, StarBlob } from "@/components/design/Glow";
import { Star, StarRow } from "@/components/design/Star";
import { ttlMemo } from "@/lib/cache/memo";
import { getCatalogStats, getPopulatedCategories } from "@/lib/catalogStats";
import { getHeroExamples, type HeroExample } from "@/lib/home/heroExamples";
import { shortProductName } from "@/lib/productDisplayName";
import { buildSearchSuggestions } from "@/lib/home/suggestions";

export const dynamic = "force-dynamic";

// The home page's numbers and examples only change when an import runs, so they are kept in
// memory for five minutes per server instance instead of being read on every view.
const loadHomeData = ttlMemo(
  async () => {
    const [stats, categories] = await Promise.all([getCatalogStats(), getPopulatedCategories()]);
    const suggestions = await buildSearchSuggestions(categories);
    const examples = await getHeroExamples(suggestions.map((s) => ({ category: s.category, priority: s.priority })));
    return { stats, suggestions, examples };
  },
  5 * 60 * 1000,
  () => "home",
);

function ExampleCard({ example, second }: { example: HeroExample; second?: boolean }) {
  const { product, rating } = example;
  const photo = product.images.find((img) => img.kind === "official") ?? product.images[0];
  return (
    <div
      className={`glass swap ${second ? "swap-b pointer-events-none" : ""} absolute left-0 ${second ? "top-0" : "top-10"} w-full box-border rounded-[26px] p-5 flex flex-col gap-2.5`}
      aria-hidden={second ? true : undefined}
    >
      <span className="mono text-[11px]">
        Real example · {example.categoryLabel} for {example.priorityLabel.toLowerCase()}
      </span>
      <span className="relative h-[120px] rounded-[18px] overflow-hidden bg-white/30 border border-white/70 flex items-center justify-center">
        <span
          aria-hidden="true"
          className="absolute left-1/2 top-[55%] w-[220px] h-[220px] -translate-x-1/2 -translate-y-1/2 rounded-full"
          style={{ background: "radial-gradient(circle, rgba(203,190,255,.9) 0%, rgba(255,196,168,.6) 40%, rgba(255,196,168,0) 70%)", filter: "blur(18px)" }}
        />
        <ProductPhoto photo={photo} category={product.category} name={product.name} className="relative h-[108px] w-[108px] rounded-2xl" contain px={300} />
      </span>
      <span className="text-[15px] text-[var(--color-text-muted)] line-clamp-2" title={product.name}>
        {shortProductName(product.name)}
      </span>
      {rating.average !== null ? (
        <span className="flex items-baseline gap-3.5">
          <span className="font-display font-extralight text-[44px] leading-none tracking-[-0.03em]">{rating.average.toFixed(1)}</span>
          <StarRow value={rating.average} size={15} />
        </span>
      ) : (
        <span className="text-sm text-[var(--color-text-muted)]">Not enough rated reviews yet</span>
      )}
      <span className="flex items-center gap-2.5 flex-wrap">
        <FitBadge label={example.fit} />
        <span className="text-sm">for {example.priorityLabel.toLowerCase()}</span>
      </span>
      {example.reason && <span className="text-sm leading-[1.55] text-[#3E3844]">{example.reason}</span>}
      <span className="h-px bg-[rgba(30,26,34,.10)]" />
      <span className="mono text-[11px]">
        Based on {rating.totalReviews} review{rating.totalReviews === 1 ? "" : "s"} on file
      </span>
    </div>
  );
}

const STEPS = [
  {
    n: "01",
    title: "Tell RateIt what matters",
    body: "Comfort, battery, scent, budget: pick the things you care about. A few taps, no account.",
    orb: "radial-gradient(circle at 40% 40%, #FFD9A8, #FF9E66)",
  },
  {
    n: "02",
    title: "Search or browse",
    body: "Ask in your own words or pick a category. RateIt reads the stored reviews that talk about your priorities.",
    orb: "radial-gradient(circle at 40% 40%, #FFC1D6, #E79BC0)",
  },
  {
    n: "03",
    title: "Get a verdict per priority",
    body: "Good fit, Trade-off, or Not stated, with the reasons and the real reviews behind each one.",
    orb: "radial-gradient(circle at 40% 40%, #E3D8FF, #A88BFF)",
  },
];

const VERDICTS = [
  {
    label: "good_fit" as const,
    title: "Good fit.",
    body: "Reviewers keep saying this works well for the thing you care about, and few say otherwise.",
    bg: "#F6EFE8",
    blob: "orange-violet" as const,
    blobStyle: { left: -70, top: -90, width: 480, height: 480, transform: "rotate(-6deg)" },
  },
  {
    label: "trade_off" as const,
    title: "Trade-off.",
    body: "Reviewers report a real downside here, or disagree depending on how they use it. We show both sides.",
    bg: "#F1EEF7",
    blob: "violet-blue" as const,
    blobStyle: { right: -90, top: -80, width: 480, height: 480, transform: "rotate(12deg)" },
  },
  {
    label: "not_enough_reviews" as const,
    title: "Not stated.",
    body: "Too few reviews mention it to say anything. We tell you that plainly instead of guessing.",
    bg: "#F4F2EC",
    blob: "lemon-orange" as const,
    blobStyle: { left: 0, top: -100, width: 460, height: 460, transform: "rotate(-18deg)" },
  },
];

export default async function Home() {
  const { stats, suggestions, examples } = await loadHomeData();

  return (
    <div className="relative w-full overflow-hidden">
      {/* ============ HERO ============ */}
      <section className="relative max-w-[1240px] mx-auto px-4 sm:px-8 pt-4 sm:pt-6 pb-14 sm:pb-16 flex flex-wrap items-center gap-8">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -left-[220px] top-[200px] w-[560px] h-[560px] rounded-full opacity-50"
          style={{ background: "radial-gradient(circle, #FFE6A8 0%, rgba(255,230,168,0) 70%)", filter: "blur(40px)" }}
        />
        <div className="relative z-[2] flex-[1_1_460px] min-w-0 flex flex-col gap-5">
          <div className="mono">Review matching · On the web</div>
          <h1 className="m-0 text-[clamp(40px,4.6vw,68px)] font-extralight leading-[1.04] tracking-[-0.025em]">Know if it fits you, before you buy.</h1>
          <p className="m-0 max-w-[480px] text-[17px] leading-[1.55] text-[var(--color-text-muted)]">
            Tell RateIt what matters to you. It reads real reviews, shows what fits and what is a trade-off, and links every claim to who
            said it.
          </p>
          <div className="flex flex-col gap-3 max-w-[540px]">
            <HeroSearch />
            {suggestions.length > 0 && (
              <div className="flex flex-wrap gap-2 items-center">
                <span className="mono text-[11px] mr-1">Try</span>
                {suggestions.slice(0, 3).map((s) => (
                  <Link key={s.href} href={s.href} className="chip text-[13px]">
                    {s.label}
                  </Link>
                ))}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-3 mt-1.5 text-sm text-[var(--color-text-muted)]">
              <span>Want verdicts right on store pages?</span>
              <a href="#browser" className="btn-ghost h-11 px-[18px] text-sm font-normal">
                Browser extension · coming soon
              </a>
            </div>
          </div>
        </div>

        <div className="relative flex-[1_1_480px] min-w-0 h-[480px] sm:h-[500px]">
          <Glow color="violet" className="-right-[120px] -top-[90px] w-[340px] h-[340px]" />
          <StarBlob
            name="orange-violet"
            className="left-1/2 top-1/2 w-[680px] h-[680px]"
            style={{ transform: "translate(-50%, -50%) rotate(-8deg)" }}
          />
          {examples.length > 0 && (
            <div className="absolute left-1/2 top-1/2 z-[2] w-[min(310px,calc(100%-8px))] h-[460px] -translate-x-1/2 -translate-y-1/2">
              <div className="floaty relative w-full h-full">
                <ExampleCard example={examples[0]} />
                {examples[1] && <ExampleCard example={examples[1]} second />}
              </div>
            </div>
          )}
          <div className="glass absolute z-[4] left-0 bottom-4 sm:bottom-6 px-[18px] py-3 rounded-full hidden sm:flex items-center gap-2.5 text-[13px]" aria-hidden="true">
            <span className="w-2 h-2 rounded-full bg-[#FF8A4C] shadow-[0_0_0_4px_rgba(255,138,76,.25)]" />
            Reading reviews…
          </div>
          <div className="glass absolute z-[4] -right-3 top-2 px-4 py-2.5 rounded-full text-[13px] hidden sm:block" aria-hidden="true">
            Matched to your priorities
          </div>
        </div>
      </section>

      {/* ============ PROBLEM ============ */}
      <section aria-labelledby="problem-heading" className="relative px-4 sm:px-8 py-16 sm:py-20">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 top-1/2 w-[900px] h-[420px] -translate-x-1/2 -translate-y-1/2 rounded-full opacity-50"
          style={{ background: "radial-gradient(ellipse, #E9DEFF 0%, #FFE3D1 45%, rgba(250,247,243,0) 72%)", filter: "blur(50px)" }}
        />
        <Glow color="lemon" className="left-[4%] top-[30px] w-[260px] h-[260px]" />
        <Glow color="violet" className="right-[6%] bottom-2.5 w-[220px] h-[220px]" />
        <div className="relative max-w-[980px] mx-auto text-center flex flex-col gap-5 items-center">
          <div className="mono">Why not just read the store reviews?</div>
          <h2 id="problem-heading" className="m-0 text-[clamp(30px,3.4vw,46px)] font-extralight leading-[1.15] tracking-[-0.02em]">
            You&rsquo;ve read forty reviews.
            <br />
            You still don&rsquo;t know if it&rsquo;s right <span className="font-normal">for you</span>.
          </h2>
          <p className="m-0 max-w-[560px] text-[17px] leading-[1.6] text-[var(--color-text-muted)]">
            A star rating averages everyone together. RateIt pulls out what reviewers said about the things you care about, and shows you who
            said it.
          </p>
        </div>
      </section>

      {/* ============ HOW IT WORKS ============ */}
      <section id="how" aria-labelledby="how-heading" className="relative max-w-[1240px] mx-auto px-4 sm:px-8 pt-12 pb-16 sm:pb-20 flex flex-col gap-9">
        <Glow color="violet" className="-right-[140px] top-[60px] w-[560px] h-[560px]" />
        <Glow color="lemon" className="left-[12%] -bottom-[60px] w-[380px] h-[380px]" />
        <div className="relative flex flex-wrap justify-between items-end gap-6">
          <div className="flex flex-col gap-[18px]">
            <div className="mono">How it works</div>
            <h2 id="how-heading" className="m-0 text-[clamp(32px,3.2vw,46px)] font-extralight leading-[1.05] tracking-[-0.02em]">
              Three steps.
              <br />
              Zero scrolling.
            </h2>
          </div>
          <p className="m-0 max-w-[380px] text-base leading-[1.6] text-[var(--color-text-muted)]">
            No account needed. Your priorities shape the answer, and you can change them any time.
          </p>
        </div>
        <ol className="relative grid grid-cols-[repeat(auto-fit,minmax(min(280px,100%),1fr))] gap-5 list-none p-0 m-0">
          {STEPS.map((step) => (
            <li key={step.n} className="glass rounded-[26px] p-6 min-h-[220px] flex flex-col justify-between gap-6">
              <div className="flex justify-between items-center">
                <span className="mono">{step.n}</span>
                <span className="w-11 h-11 rounded-full blur-[2px]" style={{ background: step.orb }} aria-hidden="true" />
              </div>
              <div className="flex flex-col gap-3">
                <h3 className="m-0 text-2xl font-light leading-[1.15]">{step.title}</h3>
                <p className="m-0 text-[15px] leading-[1.6] text-[var(--color-text-muted)]">{step.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      {/* ============ VERDICTS ============ */}
      <section id="verdicts" aria-labelledby="verdicts-heading" className="relative max-w-[1240px] mx-auto px-4 sm:px-8 pt-12 pb-16 sm:pb-20 flex flex-col gap-9">
        <div className="flex flex-col gap-[18px] items-center text-center">
          <div className="mono">Three honest answers</div>
          <h2 id="verdicts-heading" className="m-0 text-[clamp(32px,3.2vw,46px)] font-extralight leading-[1.05] tracking-[-0.02em]">
            Not a score. A verdict for you.
          </h2>
        </div>
        <ul className="grid grid-cols-[repeat(auto-fit,minmax(min(300px,100%),1fr))] gap-5 list-none p-0 m-0">
          {VERDICTS.map((v) => (
            <li key={v.title} className="relative rounded-[32px] overflow-hidden min-h-[320px] sm:min-h-[340px]" style={{ background: v.bg }}>
              <StarBlob name={v.blob} style={v.blobStyle} />
              <div className="glass absolute left-5 right-5 bottom-5 rounded-3xl p-[26px] flex flex-col gap-3">
                <FitBadge label={v.label} emptyText="Not stated" className="self-start" />
                <h3 className="m-0 text-[28px] font-light leading-[1.05]">{v.title}</h3>
                <p className="m-0 text-sm leading-[1.55] text-[#3E3844]">{v.body}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      {/* ============ TRUST ============ */}
      <section id="trust" aria-label="Why trust RateIt" className="max-w-[1240px] mx-auto px-4 sm:px-8 pt-8 pb-16 sm:pb-20 flex flex-col gap-8">
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(260px,100%),1fr))] gap-10">
          {[
            ["No ads in the answer", "Brands can’t pay for a better verdict."],
            ["Receipts included", "Every verdict links back to the reviews it came from."],
            ["Built around you", "Your priorities shape the answer. Change them any time."],
          ].map(([eyebrow, line]) => (
            <div key={eyebrow} className="border-t border-[rgba(30,26,34,.18)] pt-6 flex flex-col gap-3">
              <span className="mono">{eyebrow}</span>
              <p className="m-0 font-display font-light text-xl leading-[1.3]">{line}</p>
            </div>
          ))}
        </div>
        <p className="m-0 text-sm text-[var(--color-text-muted)] max-w-[720px]">
          Every product shown has verified U.S. availability, a USD listed price from the source (labeled with its date) or an honest
          &ldquo;Price unavailable,&rdquo; and reviews that link back to their source. Today that is{" "}
          <strong className="font-medium text-[var(--color-text)]">{stats.totalReviews.toLocaleString("en-US")} reviews</strong> across{" "}
          <strong className="font-medium text-[var(--color-text)]">{stats.totalProducts.toLocaleString("en-US")} products</strong>.{" "}
          <Link href="/trust" className="underline font-medium text-[var(--color-text)]">
            See Trust and sources
          </Link>
        </p>
      </section>

      {/* ============ CTA ============ */}
      <section id="get" aria-labelledby="cta-heading" className="relative px-4 sm:px-8 pt-4 pb-16 sm:pb-20">
        <div className="relative max-w-[1176px] mx-auto rounded-[40px] overflow-hidden min-h-[380px] bg-[#F5EFEA] flex items-center justify-center">
          <StarBlob name="orange-violet" className="left-1/2 top-1/2 w-[900px] h-[900px]" style={{ transform: "translate(-50%, -50%) rotate(14deg)" }} />
          <Glow color="violet" className="-left-20 -bottom-[120px] w-[420px] h-[420px]" />
          <Glow color="lemon" className="-right-[60px] -top-20 w-[320px] h-[320px]" />
          <div className="glass relative mx-4 my-10 sm:mx-6 max-w-[600px] rounded-[30px] px-6 py-9 sm:px-10 flex flex-col items-center gap-4 text-center">
            <Star size={32} className="text-[var(--color-ink)]" />
            <h2 id="cta-heading" className="m-0 text-[clamp(30px,3.2vw,44px)] font-extralight leading-[1.05] tracking-[-0.02em]">
              Shop like you&rsquo;ve read every review.
            </h2>
            <p className="m-0 text-base leading-[1.6] text-[#3E3844]">Three clicks, under a minute, with real reviews. A browser extension may follow.</p>
            <div className="flex flex-wrap gap-3 justify-center">
              <Link href="/find" className="btn-dark h-12 px-7 text-[15px]">
                Ask RateIt
              </Link>
              <Link href="/find?view=category" className="btn-ghost h-12 px-[26px] text-[15px] font-normal">
                Browse by category
              </Link>
            </div>
          </div>
        </div>
      </section>

      <ExtensionTeaser />
    </div>
  );
}
