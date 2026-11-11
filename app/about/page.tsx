import type { Metadata } from "next";

export const metadata: Metadata = { title: "About: RateIt" };

const TEAM = [
  { name: "Ojasvi Shrivastava", role: "AI and data" },
  { name: "Bertina Davoodi", role: "Engineering" },
  { name: "Congruo Guan", role: "UX and prototype" },
  { name: "Carlos Galvez", role: "Marketing and growth" },
  { name: "Emma Chataigner", role: "Controller" },
];

export default function AboutPage() {
  return (
    <div className="max-w-2xl mx-auto px-4 py-10 flex flex-col gap-8">
      <div>
        <h1 className="text-4xl font-serif-heading">About RateIt</h1>
        <p className="mt-3 text-[var(--color-text)]">
          RateIt matches a shopper&rsquo;s own priorities to real review evidence, so you
          can see what fits, what is a trade-off, and who said it.
        </p>
        <p className="mt-2 text-xs text-[var(--color-text-muted)]">
          RateIt began as a project from UC Berkeley ENGIN 183C, the Connected Life
          Challenge Lab, Fall 2026, and remains a non-commercial build.
        </p>
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="text-2xl font-serif-heading">Why we started with headphones</h2>
        <p className="text-sm text-[var(--color-text)]">
          Headphones have many similar models with real trade-offs: comfort, noise
          cancelling, battery, sound, price, and durability. It is a high-consideration
          purchase people research before buying, which made it a good first test of
          whether priority matching actually helps. The matching system itself is
          category-agnostic: adding running shoes as a second category was a data task
          (new priorities, products, and reviews), not a rewrite of the matching logic.
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-2xl font-serif-heading">The research so far</h2>
        <p className="text-sm text-[var(--color-text)]">
          In early qualitative research, 8 shoppers did a think-aloud task researching a
          real purchase. 6 of 8 started on Amazon or Google. 5 of 8 cross-checked on
          Reddit, YouTube, or TikTok. 4 of 8 said a reviewer&rsquo;s use case affected how
          much they trusted the review. This is early qualitative research with 8
          participants, not a statistic, and we do not treat it as proof.
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-2xl font-serif-heading">Business model hypotheses</h2>
        <p className="text-sm text-[var(--color-text)]">
          We have not tested how RateIt would make money. Current hypotheses, all
          untested:
        </p>
        <ul className="flex flex-col gap-2 text-sm text-[var(--color-text)]">
          <li>Consumer premium: a paid tier with deeper matching or more categories.</li>
          <li>Retailer tools: paid tools for stores to understand their own reviews.</li>
          <li>Affiliate referrals: a cut of sales, which would never affect ranking.</li>
        </ul>
        <p className="text-sm text-[var(--color-text-muted)]">
          There is no paywall and no pricing in this build.
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-2xl font-serif-heading">Coming next: browser extension</h2>
        <p className="text-sm text-[var(--color-text)]">
          This website calls an insight API that is source-agnostic by design. A browser
          extension could call the same API on any shopping site later. That decision has
          not been made yet.
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-2xl font-serif-heading">Team</h2>
        <ul className="flex flex-col gap-2 text-sm text-[var(--color-text)]">
          {TEAM.map((member) => (
            <li key={member.name}>
              <strong>{member.name}</strong>: {member.role}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
