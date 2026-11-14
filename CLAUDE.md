# RateIt: Rules for working in this repo

RateIt helps U.S. shoppers understand which product experiences are relevant to them: it
reads real review experiences, matches them to a shopper's own stated priorities, and shows
what fits, what is a trade-off, and who said it, with a link to the original source.
Tagline: "Reviews that matter to you."

RateIt does not create new reviews, and it does not scrape live marketplaces (see rule 8).
Every claim it shows traces back to a real, cited source or is labeled "Not stated."

Origin note: RateIt began as a UC Berkeley ENGIN 183C (Connected Life Challenge Lab, Fall
2026) project and remains a non-commercial build, not a live commercial product. That is
also why datasets with a noncommercial license are in scope for local use: see
`DECISIONS.md` for exactly which sources are used and under what terms.

## Product history (context, not instructions)

- Early qualitative research (8 shoppers, think-aloud task): 6 of 8 started on Amazon or
  Google, 5 of 8 cross-checked on Reddit, YouTube or TikTok, 4 of 8 said a reviewer's use
  case affected how much they trusted the review. See `app/about/page.tsx` for the full
  caveat on these numbers: they are never shown anywhere as statistics or proof, only as
  "early qualitative research, 8 participants."
- Four expected pain points: Trust, Relevance, Overload, Fragmentation.
- First wedge: premium headphones, trade-offs comfort, noise cancelling, battery, sound,
  price, durability. Running shoes shipped second once matching proved category-agnostic;
  the site now spans nine categories, data-driven from `data/categories/*.json`.
- Rule-based matching is the backbone for `/find`, `/products/[id]`, and `/compare`. `/ask`
  layers an LLM on top (via the Vercel AI SDK, currently Groq's gpt-oss-120b), grounded
  only in real, published, customer-facing-eligible review data, bound by the same "cite it
  or say not stated" rule. It is off by default: it only runs when an operator sets
  `GROQ_API_KEY`, and degrades to a clear "not configured" message otherwise, so the core
  site never depends on it.

Hypotheses (never present as proven):
- Contextual, priority-matched review summaries help shoppers decide with more confidence
  and less searching.
- Shoppers will trust "people like you" matching when it is transparent.
- A monetization path exists (consumer premium, retailer tools, affiliate referrals are all
  untested).

## Non-negotiable rules

1. No em dashes anywhere: not in code comments, UI copy, docs or commit messages. Use
   periods, commas or colons. Avoid en dashes too.
2. Every claim shown to a shopper has a source link or an explicit "Not stated" label.
   Never guess missing context.
3. Fictional or demo data (the original `data/products.json`/`data/reviews.json` fixtures
   loaded by `prisma/seed.ts`, marked `dataOrigin: "fictional_seed"`) exists only for local
   development and automated tests. It is never shown on a customer-facing surface: not in
   search, category pages, product pages, comparisons, or the AI assistant. Real data
   carries its own source attribution and is never relabeled as fictional or blended with
   the fictional set in a way that cannot be told apart. `dataOrigin` plus
   `lib/matching/eligibility.ts`'s single eligibility check is the mechanism that keeps
   them apart; never add a second, inconsistent filter elsewhere.
4. Customer-facing surfaces show only products with verified U.S. availability and a
   verified current USD price, or an explicit "Price unavailable" state. Never convert,
   relabel, or guess a price or a country; "not stated" beats a guess every time.
5. No dark patterns, no urgency timers, no fake scarcity, no forced signup. No fake
   testimonials, fake user counts, fake ratings of RateIt itself, or invented press. Accounts
   are optional and only for writing and managing community reviews (email and password,
   signed session cookie, see `DECISIONS.md`); every other surface works without one, and a
   review can always be written anonymously. `/saved` is local-only (no login), `/admin` is
   gated by a single shared token, not a real auth system.
6. Accessibility: WCAG AA contrast, full keyboard use, visible focus, semantic HTML, alt
   text, prefers-reduced-motion respected. Never use color alone for meaning (Good fit and
   Trade-off need icon plus text).
7. Plain language at about an 8th grade reading level. Specific nouns, no hype words
   ("revolutionary", "game-changing", "AI-powered" as a headline).
8. No scraping of live marketplaces, ever. Review ingestion goes through `lib/ingestion`'s
   `SourceAdapter` interface (a real, working `manual_import` adapter, a real Reddit
   adapter, and typed stubs for Amazon/Google that report exactly what credentials or
   approval each would need and do nothing else) or through `lib/datasets`' staged,
   confidence-gated dataset importers for named, inspected, locally-downloaded datasets
   (see `DECISIONS.md` for exactly which ones and their license terms). Never fill a stub
   in with scraped or invented data instead of leaving it honestly disconnected.
9. Keep dependencies lean, but real operation needs a real backend: a real Postgres
   database (Prisma; see DECISIONS.md), and an LLM via the Vercel AI SDK for `/ask` and the
   product-page AI summary when `GROQ_API_KEY` is set. Both AI features read only from the
   database (never fetch anything external),
   filter their output server-side against real, customer-facing-eligible product and
   review ids before showing it, and respect the same U.S./USD eligibility as every other
   surface, so they cannot introduce unlabeled, ineligible, or hallucinated data. Neither
   is required for the rule-based matching behind `/find`, `/products/[id]`, or `/compare`.

## Definition of done

- A new visitor reaches a product verdict in 3 clicks or fewer and under 60 seconds, with
  defaults, without typing.
- Every claim on a product page has a source link or "Not stated". No fictional or demo
  data appears on any customer-facing surface.
- Every customer-facing product has verified U.S. availability and shows a verified USD
  price or "Price unavailable".
- The site answers, on the page and without help from us, "why use this instead of store
  reviews?"
- No em dashes anywhere in the repo.
- Lighthouse accessibility 95 or higher on Home, /find and a product page. Works at 375px.
- `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` all pass.
- `DECISIONS.md` lists every default chosen and every thing that is faked.

## Working agreement

Work in stages. After each stage: run lint, typecheck and build, fix failures, report what
works, what is faked, what is next. Ask a question only if a wrong guess would cost more
than an hour to undo. Otherwise pick the sensible default and record it in `DECISIONS.md`.
