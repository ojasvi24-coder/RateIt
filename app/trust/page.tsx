import type { Metadata } from "next";
import Link from "next/link";
import { getMinQualifyingReviews } from "@/lib/catalog/config";

export const metadata: Metadata = { title: "Trust and sources: RateIt" };

function Section({ id, title, children }: { id: string; title: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="card flex flex-col gap-3 p-5">
      <h2 id={id} className="text-2xl font-serif-heading">
        {title}
      </h2>
      {children}
    </section>
  );
}

const body = "text-sm text-[var(--color-text)]";
const list = "flex flex-col gap-2 text-sm text-[var(--color-text)] list-disc pl-5";
const link = "underline text-[var(--color-blue)]";

/** What RateIt shows, where it comes from, and what it cannot promise. Written from how the site works today. */
export default function TrustPage() {
  const minReviews = getMinQualifyingReviews();
  return (
    <div className="max-w-3xl mx-auto px-4 py-10 flex flex-col gap-6">
      <div>
        <h1 className="text-4xl font-serif-heading">Trust and sources</h1>
        <p className="mt-3 max-w-2xl text-[var(--color-text)]">
          This page says what is on RateIt today, where it comes from, and what we cannot promise. If something here does
          not match what you see, tell us on the{" "}
          <Link href="/feedback" className={link}>
            feedback page
          </Link>
          .
        </p>
      </div>

      <Section id="reviews" title="Where the reviews come from">
        <ul className={list}>
          <li>
            The reviews on product pages come from the Amazon Reviews 2023 research dataset, built by the McAuley Lab at UC San
            Diego. We downloaded it ahead of time and loaded the products and reviews we show. RateIt does not scrape Amazon or
            any other store, and nothing is fetched live while you browse.
          </li>
          <li>
            Every imported review is labeled &ldquo;Marketplace&rdquo;, because it was written on Amazon. Because the dataset has no
            field for sponsored or incentivized reviews, each one shows &ldquo;No disclosure stated&rdquo;. That means the
            dataset did not say, not that we checked and found nothing.
          </li>
          <li>
            &ldquo;Open original&rdquo; opens the product&apos;s Amazon page, where the review was written. The dataset does not
            include a link to each single review, so we cannot link to one.
          </li>
          <li>
            The dataset&apos;s maintainers say they cannot assign it a license and that it is made available mainly for research.
            RateIt began as a UC Berkeley course project and is a non-commercial build, which is why it is used here. It is not a
            live commercial product.
          </li>
          <li>No review, rating or quote on RateIt is written by us. If a source does not say something, the page says &ldquo;Not stated&rdquo;.</li>
        </ul>
      </Section>

      <Section id="products" title="Which products appear">
        <p className={body}>A product is shown only if all of these are true. The same rule applies on every page, including search, comparisons and the AI.</p>
        <ul className={list}>
          <li>It has verified U.S. availability.</li>
          <li>It has a price in U.S. dollars on file. We show that price only if it was checked in the last 30 days. If not, the page says &ldquo;Price unavailable&rdquo; and when it was last checked. We never convert or guess a price.</li>
          <li>It has a product photo that loads. If a photo fails to load on your screen, we show a plain illustration instead.</li>
          <li>
            It has at least {minReviews} detailed reviews. Duplicates and one-line reviews such as &ldquo;great product&rdquo; do not
            count toward that number.
          </li>
        </ul>
        <p className={body}>
          Two clean-ups are done by hand, not by the automatic rule. We removed accessories such as case covers, cables and
          chargers from the headphones category. And we check that every product has a stored listing link, so the Shop button
          has somewhere to go. Other categories may still hold an accessory we have not caught yet.
        </p>
      </Section>

      <Section id="prices" title="Prices and the Shop button">
        <ul className={list}>
          <li>
            A price is shown only if it was checked in the last 30 days. Most prices on RateIt came from a 2023 dataset snapshot, so
            for most products the page says &ldquo;Price unavailable&rdquo; with &ldquo;Last checked Sep 2023&rdquo; or similar,
            instead of an old number. Use the button to see today&apos;s price on Amazon.
          </li>
          <li>
            &ldquo;See today&apos;s price on Amazon&rdquo; opens the product&apos;s original Amazon listing in a new tab. It is a plain link with no
            affiliate tag, so RateIt earns nothing from it. RateIt has no ads.
          </li>
          <li>
            On the comparison page, a &ldquo;Lowest listed price&rdquo; or &ldquo;Lowest checked price&rdquo; badge only appears when at
            least two of the products being compared have a current price. Budget filters work the same way: a product with no
            current price is left out of an &ldquo;under $50&rdquo; result.
          </li>
          <li>
            RateIt cannot refresh prices on its own. That would mean reading live Amazon pages, which we do not do. When the site&apos;s
            owner checks a price by hand on Amazon and enters it, the product shows &ldquo;Checked on Amazon&rdquo; with the month and
            the price, for 30 days. After that it goes back to &ldquo;Price unavailable&rdquo;. Amazon can still change it the next day.
          </li>
          <li>
            Amazon may have changed or removed a listing since the data was collected, and we cannot check that ourselves. If a Shop
            link ends on a missing page, tap &ldquo;Link not working?&rdquo; next to it. We review the reports, and a product whose
            listing is gone is hidden. Next to every Shop button there is also a plain &ldquo;Search Amazon instead&rdquo; link for that product, so a
            missing page never leaves you stuck.
          </li>
          <li>
            When we check listings, a page that is not found is hidden. A listing that is only &ldquo;currently unavailable&rdquo; is kept,
            because it is often temporary, and is hidden only if it is still unavailable a month or more later. We check the products
            shoppers see first, and use your reports to find the rest.
          </li>
        </ul>
      </Section>

      <Section id="matching" title="How products are matched and ranked">
        <ul className={list}>
          <li>
            You pick priorities. We count how many detailed reviews are positive or negative about each one, then mark each product
            Good fit, Trade-off or Mixed with an icon and words. If fewer than three reviews cover a priority, we say there are not
            enough reviews instead of guessing.
          </li>
          <li>
            A small scoring model that we trained ourselves orders the products that pass your filters. It runs on our own server.
            It was trained on a small set of hand-labeled shopper scenarios, so treat the order as a guide, not proof of the best
            product. If the model is switched off, a plain rule-based score takes over.
          </li>
          <li>
            On the comparison page, the &ldquo;Reviews cover&rdquo; line on a product lists the topics that at least 5 reviews
            mention. If you have not picked priorities yourself, we start with the ones your products have the most reviews for,
            and say so.
          </li>
          <li>
            Ranking uses only your priorities and the review evidence. Price, brand and links do not change it, and nobody pays to
            be ranked higher.
          </li>
        </ul>
        <p className={body}>
          More detail is on the{" "}
          <Link href="/how-it-works" className={link}>
            How it works
          </Link>{" "}
          page.
        </p>
      </Section>

      <Section id="ai" title="The AI features">
        <ul className={list}>
          <li>
            Ask RateIt, the summary on a product page, and the question box on the comparison page use an AI language model, when
            the site operator has turned it on. When it is off, the rest of the site works the same.
          </li>
          <li>
            The model is shown only reviews and facts already stored on RateIt for the products you asked about. It does not browse
            the web. Its answer is checked on our server against real product and review ids before you see it.
          </li>
          <li>
            It can still be wrong or miss a point, so answers say who said what and say what the reviews do not cover. Answers are
            saved, so asking the same question again does not call the AI again.
          </li>
          <li>The model is not retrained on your reviews. Reviews you write are used as review evidence, like every other review.</li>
        </ul>
      </Section>

      <Section id="community" title="Community reviews and accounts">
        <ul className={list}>
          <li>
            Anyone can write a review on a product page. It is labeled &ldquo;Rate It community review&rdquo; and is never mixed in
            with imported reviews without that label. We cannot verify that a community reviewer bought the product.
          </li>
          <li>
            You can write a review without an account, or sign in to show your name and to edit or delete your review from any
            device. Each account, or each browser if you are not signed in, can leave one review per product.
          </li>
          <li>
            Short or generic reviews are still shown, but they are marked as not counted toward comparisons or the AI. An
            administrator can hide a review that breaks the rules.
          </li>
          <li>
            Detailed reviews, the ones that say something concrete, are shown first. Short ones are folded behind a single line and
            marked as not counted. While you write, small tips show what would make your review more useful (what you
            used it for, how long, a concrete detail, a downside), and they never stop you from posting.
          </li>
          <li>
            Anyone can tap &ldquo;Report this review&rdquo; on a community review and pick a reason. A report hides nothing on its
            own. We read the review and decide, and the report stores the review and the reason, not who sent it.
          </li>
          <li>
            For an account we keep your email, display name and a salted hash of your password, never the password itself. There is
            no email check or password reset yet, so a lost password means a lost account.
          </li>
        </ul>
      </Section>

      <Section id="privacy" title="What stays in your browser">
        <ul className={list}>
          <li>Saved products and your compare picks are stored in your browser only. They do not follow you to another device.</li>
          <li>
            RateIt uses two cookies, both only when needed: a sign-in cookie if you sign in, and a random id so you can edit an
            anonymous review you wrote. RateIt has no ad or tracking scripts.
          </li>
          <li>Feedback you send on the feedback page is stored so we can read it. A &ldquo;Link not working?&rdquo; report stores only the product, not who sent it.</li>
        </ul>
      </Section>

      <Section id="limits" title="What we cannot verify">
        <ul className={list}>
          <li>That a reviewer owns the product, that a star rating was not manipulated, or that a review is honest. We do not try to detect fake reviews.</li>
          <li>That a price or listing is still current. The data is a snapshot, not a live feed.</li>
          <li>That the dataset covers every product or every review a store has. It is a sample.</li>
        </ul>
      </Section>

      <Section id="attribution" title="Dataset credits">
        <ul className={list}>
          <li>
            Amazon Reviews 2023, McAuley Lab, UC San Diego (Hou et al., &ldquo;Bridging Language and Items for Retrieval and
            Recommendation&rdquo;, 2024). Source of the products, prices, photos and reviews shown on RateIt.
          </li>
          <li>
            A small number of reviews come from the same lab&apos;s earlier Amazon review data (2018), which they also release for
            research.
          </li>
        </ul>
      </Section>
    </div>
  );
}
