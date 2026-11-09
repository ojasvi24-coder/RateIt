# RateIt: Rules for working in this repo

RateIt is a UC Berkeley ENGIN 183C (Connected Life Challenge Lab, Fall 2026) startup concept.
Mission: "Understand which product experiences are relevant to you."
Tagline: "Reviews that matter to you."

RateIt does not create new reviews. It takes a shopper's own priorities, reads existing review
experiences, and shows what fits, what is a trade-off, and who said it, with a link to the
original source.

## Ground truth vs. hypothesis (never blur these in UI copy)

Facts from our own materials:
- Early qualitative research: 8 shoppers did a think-aloud task researching a real purchase.
  6 of 8 started on Amazon or Google. 5 of 8 cross-checked on Reddit, YouTube or TikTok.
  4 of 8 said a reviewer's use case affected how much they trusted the review.
- Four expected pain points: Trust, Relevance, Overload, Fragmentation.
- Observed journey: Need, Search, Ratings, Read reviews, Cross-check, Compare, Decide.
  Friction starts at steps 4 to 6, when reviews conflict.
- First category (deliberate wedge): premium headphones. Trade-offs: comfort, noise
  cancelling, battery, sound, price, durability.
- Persona: Maya, buying headphones for 12+ hour flights. Must-haves: comfort, noise
  cancelling, battery.
- Build plan: website plus browser extension later (not a mobile app), headphones as the
  deliberate first wedge, three starting priorities (comfort, travel, battery), simple
  rule-based matching first, not advanced AI, every claim links to its source, missing
  context is labeled "not stated" and never guessed. Running shoes shipped as a second
  category once the matching system proved category-agnostic; the rule-based matcher
  above remains the backbone for `/find`, `/products/[id]`, and `/compare`. An optional
  `/ask` assistant layers a real LLM (Claude) on top, explicitly requested later, grounded
  only in the same fictional review data and bound by the same "cite it or say not stated"
  rule (see `app/api/assistant/route.ts`). It is off by default: it only runs when an
  operator sets `ANTHROPIC_API_KEY`, and `/ask` degrades to a clear "not configured"
  message otherwise, so the core site never depends on it.

Hypotheses (never present as proven):
- Contextual, priority-matched review summaries help shoppers decide with more confidence
  and less searching.
- Shoppers will trust "people like you" matching when it is transparent.
- A monetization path exists (consumer premium, retailer tools, affiliate referrals are all
  untested).

## Honesty rules for all copy and data

- The 6/8, 5/8, 4/8 numbers may appear only with the label "early qualitative research,
  8 participants". Never call them statistics or proof.
- All sample products, reviews and reviewers in the MVP are fictional and labeled
  "Illustrative sample data" in the UI. Never attribute invented opinions to real brands,
  real products or real people. Use fictional product names (for example "Nimbus ANC") and
  fictional stores.
- No fake testimonials, fake user counts, fake ratings of RateIt itself, or invented press.

## Non-negotiable rules

1. No em dashes anywhere: not in code comments, UI copy, docs or commit messages. Use
   periods, commas or colons. Avoid en dashes too.
2. Every claim shown to a shopper has a source link or an explicit "Not stated" label.
   Never guess missing context.
3. The original seed data (headphones and running shoes, migrated from `/data` into the
   database by `prisma/seed.ts`) is fictional and labeled "Illustrative sample data".
   Real data can enter the database through `lib/ingestion` (see rule 8); if it ever does,
   it must carry its own real source attribution, never be relabeled as fictional, and
   never be blended with the fictional seed set without a way to tell them apart.
4. Never present the research numbers as statistics. Use the exact caveat above.
5. No dark patterns, no urgency timers, no fake scarcity, no forced signup. No real
   accounts; `/saved` is local-only (no login), `/admin` is gated by a single shared
   token, not a real auth system. See DECISIONS.md for the documented path to real auth.
6. Accessibility: WCAG AA contrast, full keyboard use, visible focus, semantic HTML, alt
   text, prefers-reduced-motion respected. Never use color alone for meaning (Good fit and
   Trade-off need icon plus text).
7. Plain language at about an 8th grade reading level. Specific nouns, no hype words
   ("revolutionary", "game-changing", "AI-powered" as a headline).
8. No scraping of live marketplaces, ever. Review ingestion goes through
   `lib/ingestion`'s `SourceAdapter` interface: a real, working `manual_import` adapter
   (operator-supplied data, validated, deduped, matched to a product) and typed stubs for
   Amazon, Google, and Reddit that report exactly what credentials or approval each would
   need and do nothing else. Never fill a stub in with scraped or invented data instead of
   leaving it honestly disconnected.
9. Keep dependencies lean, but real operation needs a real backend: a database (Prisma,
   SQLite in dev with a documented path to Postgres in prod; see DECISIONS.md), and the
   Anthropic API for `/ask` and the product-page AI summary when `ANTHROPIC_API_KEY` is
   set. Both AI features read only from the database (never fetch anything external) and
   filter their output server-side against real product and review ids before showing it,
   so they cannot introduce unlabeled data or hallucinated citations. Neither is required
   for the rule-based matching behind `/find`, `/products/[id]`, or `/compare`.

## Definition of done

- A new visitor reaches a product verdict in 3 clicks or fewer and under 60 seconds, with
  defaults, without typing.
- Every claim on a product page has a source link or "Not stated". Sample data is labeled
  everywhere it appears.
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
