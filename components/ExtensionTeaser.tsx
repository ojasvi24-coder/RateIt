import { Sparkle } from "@/components/Sparkle";
import { Logo } from "@/components/Logo";

/**
 * "Coming soon" teaser for a browser extension. The extension does not exist yet, so everything
 * here is labeled as a concept: the picture is a generic sketch (blank product, the site's own
 * label words) with no real product, review, rating or price, and the text says plainly that
 * nothing can be installed today. No sign-up or email is asked for.
 */

const IDEAS = [
  { title: "Your priorities, remembered", body: "Pick what matters once, like comfort or battery, and carry it to the stores you shop on." },
  { title: "Fit at a glance", body: "See Good fit, Trade-off or Not stated for those priorities right on the product page." },
  { title: "Back to the sources", body: "Every line would link to the reviews it came from, just like on RateIt." },
];

const SKETCH_ROWS = [
  { label: "Priority one", badge: "Good fit", icon: "✓", tone: "var(--color-good-bg)", ink: "var(--color-good)" },
  { label: "Priority two", badge: "Trade-off", icon: "⚠", tone: "var(--color-gold-bg)", ink: "var(--color-gold)" },
  { label: "Priority three", badge: "Not stated", icon: "?", tone: "var(--color-bg-raised)", ink: "var(--color-text-muted)" },
];

function BrowserSketch() {
  return (
    <figure className="m-0 flex flex-col gap-3">
      <div aria-hidden="true" className="relative rounded-2xl border-2 border-[var(--color-ink)] bg-[var(--color-bg-raised)] shadow-[var(--shadow-pop)]">
        {/* window bar */}
        <div className="flex items-center gap-2 rounded-t-[0.9rem] border-b-2 border-[var(--color-ink)] bg-[var(--color-bg-sunken)] px-3 py-2">
          <span className="h-2.5 w-2.5 rounded-full bg-[var(--color-coral)]" />
          <span className="h-2.5 w-2.5 rounded-full bg-[var(--color-accent-warm)]" />
          <span className="h-2.5 w-2.5 rounded-full bg-[var(--color-lime)] ring-1 ring-[var(--color-ink)]" />
          <span className="ml-2 flex-1 truncate rounded-full border border-[var(--color-border-strong)] bg-white px-3 py-1 text-[11px] text-[var(--color-text-muted)]">
            a store&apos;s product page
          </span>
          <span className="flex h-7 w-7 items-center justify-center rounded-lg border-2 border-[var(--color-ink)] bg-[var(--color-lime)]">
            <Logo size={18} />
          </span>
        </div>
        <div className="grid grid-cols-[1fr_1.1fr] gap-3 p-4">
          {/* the store page, drawn as blank blocks */}
          <div className="flex flex-col gap-2">
            <div className="aspect-square rounded-xl bg-[var(--color-bg-sunken)]" />
            <div className="h-3 w-4/5 rounded-full bg-[var(--color-border)]" />
            <div className="h-3 w-3/5 rounded-full bg-[var(--color-border)]" />
            <div className="mt-1 h-6 w-1/2 rounded-full bg-[var(--color-border-strong)]" />
          </div>
          {/* the RateIt panel */}
          <div className="float-slow flex flex-col gap-2 rounded-xl border-2 border-[var(--color-ink)] bg-white p-3 shadow-[var(--shadow-pop-sm)]">
            <div className="flex items-center gap-1.5">
              <Logo size={16} />
              <span className="font-serif-heading text-sm font-bold text-[var(--color-ink)]">Fit for you</span>
            </div>
            {SKETCH_ROWS.map((row) => (
              <div key={row.label} className="flex flex-col gap-1 rounded-lg border border-[var(--color-border)] p-2">
                <span className="text-[11px] font-semibold text-[var(--color-text)]">{row.label}</span>
                <span
                  className="inline-flex w-fit items-center gap-1 rounded-full border-2 border-[var(--color-ink)] px-2 py-0.5 text-[10px] font-bold"
                  style={{ backgroundColor: row.tone, color: row.ink }}
                >
                  <span aria-hidden="true">{row.icon}</span>
                  {row.badge}
                </span>
              </div>
            ))}
            <span className="mt-0.5 text-[10px] font-semibold text-[var(--color-blue)] underline">See the reviews</span>
          </div>
        </div>
        <Sparkle className="twinkle absolute -right-3 -top-4 h-7 w-7 text-[var(--color-accent-warm)]" />
        <Sparkle className="twinkle absolute -bottom-3 -left-3 h-5 w-5 text-[var(--color-hotpink)]" />
      </div>
      <figcaption className="text-xs text-[var(--color-text-muted)]">Concept sketch only. Not a real screen, product, review or rating.</figcaption>
    </figure>
  );
}

export function ExtensionTeaser() {
  return (
    <section aria-labelledby="extension-heading" className="max-w-5xl mx-auto px-4 w-full">
      <div className="grid items-center gap-8 rounded-[var(--radius-card)] border-2 border-[var(--color-ink)] bg-[var(--color-primary-bg)] p-6 shadow-[var(--shadow-pop)] sm:p-8 md:grid-cols-2">
        <div className="flex flex-col gap-4">
          <span className="badge w-fit border-2 border-[var(--color-ink)] bg-[var(--color-lime)] px-3 py-1 text-xs text-[var(--color-ink)] shadow-[var(--shadow-pop-sm)]">
            <Sparkle className="h-3 w-3" color="var(--color-ink)" />
            Coming soon
          </span>
          <h2 id="extension-heading" className="text-3xl font-serif-heading leading-tight">
            RateIt for your browser
          </h2>
          <p className="text-sm text-[var(--color-text)]">
            We are sketching a browser extension that would bring RateIt to the store page you are already on, so you can see how
            reviews fit your priorities without leaving the tab.
          </p>
          <ul className="flex flex-col gap-3">
            {IDEAS.map((idea) => (
              <li key={idea.title} className="flex items-start gap-3">
                <span aria-hidden="true" className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 border-[var(--color-ink)] bg-white text-xs font-bold">
                  ✓
                </span>
                <span className="text-sm text-[var(--color-text)]">
                  <strong className="font-semibold">{idea.title}.</strong> {idea.body}
                </span>
              </li>
            ))}
          </ul>
          <p className="rounded-xl border-2 border-dashed border-[var(--color-ink)] bg-white/70 px-4 py-3 text-xs text-[var(--color-text)]">
            <strong>Where this stands:</strong> it is an idea, not a product. Nothing can be installed yet and there is no release
            date. RateIt works fully in your browser as a website today.
          </p>
        </div>
        <BrowserSketch />
      </div>
    </section>
  );
}
