import type { Metadata } from "next";

export const metadata: Metadata = { title: "How matching works: RateIt" };

export default function HowItWorksPage() {
  return (
    <div className="max-w-2xl mx-auto px-4 py-10 flex flex-col gap-8">
      <div>
        <h1 className="text-4xl font-serif-heading">How matching works</h1>
        <p className="mt-3 text-[var(--color-text)]">
          RateIt does not guess who you are. It matches reviews to the priorities you
          choose and to use case tags found in review text, like &ldquo;frequent
          flyer&rdquo; or &ldquo;wears glasses&rdquo;.
        </p>
      </div>

      <section className="flex flex-col gap-3">
        <h2 className="text-2xl font-serif-heading">What we do</h2>
        <ul className="flex flex-col gap-2 text-sm text-[var(--color-text)]">
          <li>
            You pick up to three priorities, like comfort, noise cancelling, or battery.
          </li>
          <li>
            We look at reviews for a product and group them by whether they report a
            positive or negative experience for each priority.
          </li>
          <li>
            Reviews from reviewers whose context matches your priority, like a frequent
            flyer rating battery life, count more toward that priority.
          </li>
          <li>
            If a priority has fewer than three reviews, we say &ldquo;not enough reviews
            yet&rdquo; instead of guessing.
          </li>
          <li>
            If reviewers disagree, we show both sides and who said each one, instead of
            averaging them into one number.
          </li>
          <li>
            You can add your own priority as free text. We match it against review text
            as a plain keyword search and label it that way.
          </li>
          <li>
            &ldquo;Ask RateIt&rdquo; is a separate, optional path: it uses an AI model to
            read the same stored reviews and answer in your own words, always citing the
            specific reviews it used. It never replaces the rule-based matching above, and
            it says plainly when there is not enough data to answer confidently.
          </li>
        </ul>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-2xl font-serif-heading">What we do not do</h2>
        <ul className="flex flex-col gap-2 text-sm text-[var(--color-text)]">
          <li>We do not infer your age, location, income, or identity.</li>
          <li>We do not guess at anything a review does not state.</li>
          <li>We do not write or generate new reviews.</li>
          <li>We do not try to detect fake reviews. See the Trust page for what we do instead.</li>
          <li>Our AI features never invent a product, a review, or a citation. They read only what is actually stored here.</li>
        </ul>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-2xl font-serif-heading">Limits of this version</h2>
        <ul className="flex flex-col gap-2 text-sm text-[var(--color-text)]">
          <li>
            The priority matching you see on product pages and in results is simple,
            explainable rules, not a machine learning model.
          </li>
          <li>
            The headphones and running shoes data shipped with this build is fictional,
            illustrative sample data. Real reviews can be added by the project operator
            through an import process; see the Trust page for how we label sources.
          </li>
          <li>Matching covers headphones and running shoes so far.</li>
        </ul>
      </section>
    </div>
  );
}
