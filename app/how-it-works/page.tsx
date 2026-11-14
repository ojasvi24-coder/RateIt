import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "How it works: RateIt" };

const STEPS = [
  {
    title: "1. You say what matters",
    body: "Pick up to three priorities, like battery, comfort or price. Add a budget if you have one. You never have to type anything or sign up.",
  },
  {
    title: "2. We filter first",
    body: "Products over your budget, outside your type, or without a U.S. price and a working photo are removed before anything is ranked.",
  },
  {
    title: "3. We read what reviewers said",
    body: "For each product we count how many real reviews are positive or negative about each of your priorities, and how detailed those reviews are. If fewer than three reviews cover a priority, we say “not enough reviews yet” instead of guessing.",
  },
  {
    title: "4. A small model orders what is left",
    body: "A scoring model we trained ourselves compares the remaining products on those review counts, the average rating and how much evidence there is. Each result lists the review evidence that moved it up.",
  },
  {
    title: "5. You see the fit and the trade-offs",
    body: "Every product is marked Good fit, Trade-off or Mixed for each priority, with who said it and a link to the original source. If reviewers disagree, we show both sides instead of averaging them.",
  },
];

export default function HowItWorksPage() {
  return (
    <div className="max-w-2xl mx-auto px-4 py-10 flex flex-col gap-10">
      <div>
        <h1 className="text-4xl font-serif-heading">How RateIt works</h1>
        <p className="mt-3 text-[var(--color-text)]">
          RateIt does not write reviews and does not guess who you are. It reads real reviews that are already
          stored here and shows the ones that matter for the priorities you choose.
        </p>
      </div>

      <ol className="flex flex-col gap-4">
        {STEPS.map((step) => (
          <li key={step.title} className="card p-5">
            <h2 className="text-xl font-serif-heading">{step.title}</h2>
            <p className="mt-2 text-sm text-[var(--color-text)]">{step.body}</p>
          </li>
        ))}
      </ol>

      <section className="flex flex-col gap-3">
        <h2 className="text-2xl font-serif-heading">The ranking model</h2>
        <ul className="flex flex-col gap-2 text-sm text-[var(--color-text)]">
          <li>
            It is a small logistic-regression model that learns which of two products fits a shopper better.
            It runs on our own server, with no outside service.
          </li>
          <li>
            We trained it on hand-labeled shopper scenarios, then tested it on scenarios it had never seen.
            It only went live because it beat both a simple rule-based score and a rating-only ranking.
          </li>
          <li>
            If the model is ever switched off, the rule-based score takes over, so ranking never depends on it.
          </li>
          <li>
            The training set is small and was labeled by one person, so treat the order as a helpful guide,
            not proof of the single best product.
          </li>
        </ul>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-2xl font-serif-heading">Comparing products</h2>
        <ul className="flex flex-col gap-2 text-sm text-[var(--color-text)]">
          <li>
            A product can be compared only if it has at least five detailed reviews, a U.S. dollar price and
            a working photo.
          </li>
          <li>The side-by-side table uses stored facts only, so it works even when the AI is down.</li>
        </ul>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-2xl font-serif-heading">Ask RateIt (optional AI)</h2>
        <ul className="flex flex-col gap-2 text-sm text-[var(--color-text)]">
          <li>
            When it is turned on, an AI model reads the strongest stored reviews for the products you chose
            and answers in two or three short lines: a direct answer, the review detail behind it, and a real drawback.
          </li>
          <li>
            The one-tap questions only appear for topics that enough reviews cover, so a default question is
            never one the reviews cannot answer.
          </li>
          <li>
            It says who said what, says plainly what the reviews do not cover, and never invents a product,
            price, review or link. Answers are saved, so the same question does not run the AI again.
          </li>
        </ul>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-2xl font-serif-heading">Community reviews</h2>
        <ul className="flex flex-col gap-2 text-sm text-[var(--color-text)]">
          <li>Every product page has a form to write a Rate It community review, from 1 to 5 stars.</li>
          <li>
            Anyone can read them. A review counts toward comparisons and Ask only if it describes real use in
            enough detail. Short or generic ones are still shown, labeled as not counted.
          </li>
          <li>
            Accounts are optional. Sign in to show your name and to edit or delete your review from any device, or
            write a review anonymously without one. An anonymous review is tied to your browser, so clearing your
            browser data means you can no longer edit or delete it.
          </li>
          <li>
            Reviews you write are used, without your name or email, as evidence when RateIt matches and ranks
            products, so they help the next shopper.
          </li>
        </ul>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-2xl font-serif-heading">What we do not do</h2>
        <ul className="flex flex-col gap-2 text-sm text-[var(--color-text)]">
          <li>We do not infer your age, location, income or identity.</li>
          <li>We do not guess at anything a review does not state.</li>
          <li>We do not write or generate reviews, and we do not detect fake reviews.</li>
          <li>We do not scrape live stores. See the <Link href="/trust" className="underline text-[var(--color-blue)]">Trust page</Link> for where the data comes from.</li>
        </ul>
      </section>
    </div>
  );
}
