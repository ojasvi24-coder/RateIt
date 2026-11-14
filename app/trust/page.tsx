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
          Every product shown here has verified U.S. availability. Reviews and photos come
          from real customer review datasets, imported locally for this non-commercial
          build and never scraped live from a running site. Each one links back to its
          original source where the source allows it. A separate fictional data set exists
          for local testing only and is never shown on this site. We are not connected to a
          live feed from any retailer; every import is a one-time, operator-run local
          download, not a running connection. Our Reddit collector is real and uses
          Reddit&apos;s own API, not scraping, but it also needs credentials this project
          does not have configured yet. Our review pipeline can also accept real reviews an
          operator supplies directly.
        </p>
        <p className="text-sm text-[var(--color-text)]">
          Visitors can also write a review on a product page. These are labeled &ldquo;Rate
          It community review&rdquo; and are never mixed in with imported reviews without
          that label. We cannot verify that a community reviewer bought the product.
          Each account, or each browser if you are not signed in, can leave one review per
          product. Accounts are optional and use an email and a password we store only as a
          salted hash; a reviewer can post under their name or anonymously. A review can be
          hidden by an administrator if it breaks the rules.
        </p>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-2xl font-serif-heading">Dataset attribution</h2>
        <p className="text-sm text-[var(--color-text)]">
          This project imports skincare review text from the{" "}
          <a
            href="https://www.kaggle.com/datasets/nadyinky/sephora-products-and-skincare-reviews"
            className="underline text-[var(--color-blue)]"
          >
            Sephora Products and Skincare Reviews dataset
          </a>{" "}
          by nadyinky, used under a{" "}
          <a href="https://creativecommons.org/licenses/by/4.0/" className="underline text-[var(--color-blue)]">
            Creative Commons Attribution 4.0 International (CC BY 4.0)
          </a>{" "}
          license. These reviews do not yet appear on a product page, since this
          dataset&apos;s own product file has no photo for us to show alongside a review, and
          we never substitute a stock or invented one.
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
        <h2 className="text-2xl font-serif-heading">The Shop button</h2>
        <p className="text-sm text-[var(--color-text)]">
          &ldquo;Shop on Amazon&rdquo; opens the product&apos;s original Amazon listing in a new tab, the page its
          reviews came from. It is a plain link with no affiliate tag, so RateIt earns nothing from it. The price
          shown here is the one recorded from the source, so use the listing to check today&apos;s price.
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
          If something looks wrong, use the{" "}
          <a href="/feedback" className="underline text-[var(--color-blue)]">
            feedback form
          </a>
          .
        </p>
      </section>
    </div>
  );
}
