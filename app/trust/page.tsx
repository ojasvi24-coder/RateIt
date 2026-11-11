import type { Metadata } from "next";

export const metadata: Metadata = { title: "Trust and sources: RateIt" };

export default function TrustPage() {
  return (
    <div className="max-w-2xl mx-auto px-4 py-10 flex flex-col gap-8">
      <div>
        <h1 className="text-4xl font-serif-heading">Trust and sources</h1>
        <p className="mt-3 text-[var(--color-text)]">
          We show what each source discloses and flag what we cannot verify. We do not
          claim to detect fake or paid reviews.
        </p>
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="text-2xl font-serif-heading">Source types</h2>
        <ul className="flex flex-col gap-2 text-sm text-[var(--color-text)]">
          <li><strong>Marketplace:</strong> a review left on a store product page.</li>
          <li><strong>Forum:</strong> a post or thread on a discussion board.</li>
          <li><strong>Video:</strong> a review published as a video.</li>
          <li><strong>Creator:</strong> a post from an individual reviewer or publication.</li>
        </ul>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-2xl font-serif-heading">Disclosure flags</h2>
        <ul className="flex flex-col gap-2 text-sm text-[var(--color-text)]">
          <li><strong>No disclosure stated:</strong> the source did not state a financial relationship.</li>
          <li><strong>Sponsored:</strong> the source disclosed the review was sponsored.</li>
          <li><strong>Incentivized:</strong> the source disclosed receiving an incentive, like a free unit.</li>
          <li><strong>Affiliate:</strong> the source disclosed an affiliate link.</li>
        </ul>
        <p className="text-sm text-[var(--color-text-muted)]">
          A disclosure flag reflects what the source stated. It is not a claim about
          whether the review is honest.
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-2xl font-serif-heading">Where our review data comes from right now</h2>
        <p className="text-sm text-[var(--color-text)]">
          Most products and reviews shipped with this build are fictional, illustrative
          sample data, built to test the matching and comparison experience, not real
          customer reviews. A separate set of real product listings and reviews has also
          been imported from a public dataset (the Amazon Sales Dataset, via Kaggle), for
          local, non-commercial development use only; these are labeled wherever they
          appear and never blended into the fictional set. We are not connected to a live
          Amazon or Google feed; this was a one-time, operator-run local import, not a
          running connection. Our Reddit collector is real and uses Reddit&apos;s own API,
          not scraping, but it also needs credentials this project does not have
          configured yet. Our review pipeline can also accept real reviews an operator
          supplies directly. Any review that is real says so in its source link, the same
          way every review here does.
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-2xl font-serif-heading">What we cannot verify</h2>
        <p className="text-sm text-[var(--color-text)]">
          We cannot confirm that a reviewer owns the product, that a star rating was not
          manipulated, or that a disclosure is complete. Every review links to its
          original source so you can judge for yourself.
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-2xl font-serif-heading">Neutrality policy</h2>
        <p className="text-sm text-[var(--color-text)]">
          If RateIt ever includes affiliate links, they will never change which products
          rank higher or which reviews we show. Ranking is based only on fit to your
          stated priorities.
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-2xl font-serif-heading">Report a problem</h2>
        <p className="text-sm text-[var(--color-text)]">
          This is a class project. If something looks wrong, use the{" "}
          <a href="/feedback" className="underline text-[var(--color-blue)]">
            feedback form
          </a>
          .
        </p>
      </section>
    </div>
  );
}
