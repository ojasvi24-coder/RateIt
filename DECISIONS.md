# Decisions and known fakes

This file lists every default chosen without asking, and every part of the MVP that is
faked, stubbed, or simplified. Keep it current as the build progresses.

## MVP transformation: real database, ingestion pipeline, AI search, admin, accounts

The founder then asked for a much bigger step: turn the class-project prototype into a
credible startup MVP, with a real source-adapter ingestion architecture, real persistence,
AI genuinely wired into search/summary/comparison, honest ratings math, accurate images or
none, and a working backend (migrations, validation, admin, health checks, rate
limiting-aware design). The instructions explicitly asked for honesty over polish: report
blockers plainly, never fabricate data presented as real, and do not call anything
"production-ready" unless it is. What follows is that honest accounting.

### Persistence: Prisma + SQLite (dev), documented path to Postgres (prod)

- Added Prisma 7 (`prisma/schema.prisma`) with SQLite for local dev (`DATABASE_URL="file:./dev.db"`
  in `.env`, resolves relative to the process working directory, i.e. the repo root, not
  `prisma/`). Used the stable `prisma@7.10.1` release, not the `8.0.0-rc` prerelease the
  CLI offered.
- Prisma 7 requires an explicit driver adapter for SQLite: `@prisma/adapter-better-sqlite3`.
  `lib/db.ts` is the single shared client instance (reused across hot reloads in dev to
  avoid exhausting SQLite's file lock).
- Schema: `Product`, `ProductIdentifier` (GTIN/UPC/EAN/MPN/model, for dedup and matching),
  `ProductImage` (official/customer/placeholder, with attribution and a verified flag),
  `Review`, `ReviewAttributeMention`, `ReviewMedia`, `IngestionRun`, `IngestionIssue`,
  `ProductAiSummary` (cache), `FeedbackSubmission`. Category and provider fields are plain
  strings (not Prisma enums) so they line up with the `CategoryId` / `ReviewProviderId`
  string unions already used throughout the TypeScript code, rather than needing a second
  parallel vocabulary.
- `prisma/seed.ts` migrates the original fictional fixture data (now `status: "published"`
  products) into the real database, idempotently (a `contentHash` per review, computed
  from product id + source provider + normalized text, makes re-seeding a no-op). Run it
  with `npx prisma db seed`.
- **Production deployment blocker, reported plainly**: SQLite's file is not viable on most
  serverless hosts (same ephemeral-filesystem issue already documented for the old
  JSON-file feedback store). Deploying for real needs `DATABASE_URL` pointed at a hosted
  Postgres (for example Neon or Vercel Postgres) instead. No such database is provisioned;
  that requires an account and credentials only the project owner can create. The schema
  and Prisma setup do not need to change, only the connection string and a
  `prisma migrate deploy` run against it.

### Real-but-honest review ingestion (`lib/ingestion/`)

- `SourceAdapter` interface (`lib/ingestion/types.ts`): any source implements
  `isConfigured()` and `fetchRaw()`, returning normalized rows the shared engine can
  validate, dedupe, match to a product, and persist.
- **`manual_import` is the one real, working adapter** (`lib/ingestion/adapters/manual-import.ts`):
  paste or POST a JSON array of reviews (Zod-validated) at `/admin/import`, and the
  ingestion engine (`lib/ingestion/engine.ts`) validates each row, matches it to an
  existing product by identifier or slug, or creates a new product as a `draft` (visible
  only in `/admin`, not in search or results, pending review), computes a content hash to
  skip exact duplicates, and records an `IngestionIssue` for anything uncertain (no
  identifier/slug/create payload given) rather than guessing which product a review
  belongs to. This genuinely works end to end today; it does not need any third-party
  credentials because the "source" is data the operator supplies directly, which the
  brief explicitly allowed as a legitimate source type alongside APIs and licensed feeds.
- **Amazon and Google remain typed stubs, not fake integrations**
  (`lib/ingestion/adapters/stubs.ts`). Each reports `isConfigured(): false` and throws a
  `NotConfiguredError` naming exactly what is missing, researched against current (as of
  this writing) public information rather than assumed from training data:
  - **Amazon**: Product Advertising API 5.0 is being deprecated in 2026 in favor of a
    "Creators API" that, per Amazon's own affiliate help pages and third-party reporting
    (not independently confirmed against Amazon's live terms), requires an approved
    Associates account meeting a recent qualifying-sales threshold. There is no
    general-purpose review feed; access is scoped to affiliates who already qualify.
  - **Google**: the Places API returns short reviews for a physical business location
    (capped at 5, no sort or date filter), not reviews of a specific product. The brief's
    own instruction ("Google business reviews must not be treated as reviews for a
    specific product") is enforced by design: this adapter cannot be made to work for
    product reviews even with credentials. A real integration would need the Shopping
    Content API for product data plus a separately licensed product-review source.
  - No credentials for either exist in this environment. Nothing was scraped, and no data
    was invented in their place; `/admin` shows both as "Not connected" with the
    requirement text above, so this is visible and honest rather than silently absent.
- **Reddit is a real, working adapter, not a stub** (`lib/ingestion/adapters/reddit.ts`),
  built after the project owner explicitly chose "official API, not page scraping" when
  this pivot's brief conflicted with the standing "no scraping of live marketplaces, ever"
  rule (see "Review collection pivot" below). It calls Reddit's official OAuth2 Data API
  (`oauth.reddit.com`), never fetches an operator-submitted URL as HTML, and never
  launches a browser. It still reports `isConfigured(): false` until
  `REDDIT_CLIENT_ID`/`REDDIT_CLIENT_SECRET`/`REDDIT_USER_AGENT` are set, which they are
  not in this environment, so it is honestly disconnected the same way Amazon and Google
  are, just real and ready to work the moment credentials exist. See "Review collection
  pivot" below for the full design and the exact setup steps.
- Product matching for dedup uses `ProductIdentifier` (type/value, for example `gtin` or
  `model`) first, then `slug`, and only creates a new product when the import row supplies
  enough fields to do so safely, specifically to satisfy the brief's "confidence checks
  that prevent mixing different products or variants."

### AI, genuinely wired in, not a demo stub

- `/ask`: a real Claude API call (`claude-opus-5-5`, structured output via Zod, see
  `app/api/assistant/route.ts`), grounded in the live database (not static JSON), with a
  server-side filter that drops any product or review id in the model's response that does
  not actually exist, so a hallucinated citation cannot reach the page. The Home page search
  bar (`components/HomeSearchBar.tsx`) routes here with the query prefilled and auto-run.
- Product pages now show an **AI-generated summary** (pros, cons, recurring complaints,
  best-fit use cases, each citing real review ids) via `components/AiProductSummary.tsx`
  and `lib/assistant/productSummary.ts`, rendered in a `Suspense` boundary so it streams in
  without blocking the rest of the page. Responses are cached per product in
  `ProductAiSummary` and only regenerated when that product's review count changes, so a
  normal page view does not always cost a live API call.
- Both features need `ANTHROPIC_API_KEY` (see `.env.example`) and degrade to a plain "not
  configured" state (or render nothing, for the product-page summary) without it, verified
  in `e2e/core-flow.spec.ts`. Neither is required for the rule-based matching behind
  `/find`, `/products/[id]`, or `/compare`, which has no AI dependency at all.
- Did not add the SDK's server-side refusal-fallback parameter (normally a default for
  `claude-opus-5-5` code per this environment's Claude API guidance), since combining it
  with the structured-output `messages.parse()` helper is not confirmed to be supported
  together; flagging this rather than guessing at an unconfirmed beta combination.
- **Real cost**: every `/ask` query and every uncached product-page summary is a metered
  Anthropic API call. This is noted in `.env.example` and should be weighed, and likely
  rate-limited, before any public deployment.

### Honest ratings (Section 7 of the brief)

- The old fixture data had a `storeAverageRating` / `storeReviewCount` pair that was
  invented, not tied to any review actually in the dataset (it simulated what a
  marketplace's own star average might look like). That does not hold up under "if
  creating an aggregate score, document the calculation" and "do not imply heterogeneous
  source ratings are perfectly comparable," so it was removed from the schema entirely.
- `lib/ratings.ts` now computes a real aggregate strictly from this app's own stored
  `Review.rating` values, normalized to a `/5` scale using each review's own
  `ratingScale` before averaging (so a hypothetical `9/10` source review and a `4.5/5`
  source review are not blended as if on the same scale), and reports `sampleSize`
  (reviews that had a rating) separately from `totalReviews` (all evidence), so a thin
  sample is visible on the product card and product page rather than hidden behind a
  confident-looking number. See `ProductCard.tsx` and the product page for the exact copy.

### Images: honest placeholders, no real or fabricated photos, manual path for the real ones

- No real product photography exists for these fictional products, and no scraped,
  stock, or AI-generated image is substituted in its place; that would misrepresent a
  fictional or unverified product as something it is not, which the brief explicitly
  forbids ("never generate images and present them as real," "never use unrelated stock
  photography as a product substitute").
- `ProductImage` (official/customer/placeholder, with `attribution`, `sourceUrl`, and a
  `verified` boolean) exists in the schema as the real data model for when actual licensed
  or operator-supplied photos exist, but nothing populates it yet. Until then, every
  product card and product page uses the same custom animated SVG illustration
  (`components/illustrations/`) as an explicit, consistent placeholder, never presented as
  a photo. Adding a real verified photo is a follow-up: write a row to `ProductImage` with
  `verified: true` and swap the `<ProductIllustration>` for an `<img>` when one exists;
  that swap was not built since there is no real photo yet to test it against.

### Accounts and saved items

- No auth provider (Clerk, NextAuth, etc.) is wired up; that needs the project owner to
  choose a provider and create credentials/an app registration, which this agent cannot do
  on its own. Per the brief's own fallback instruction ("Otherwise, implement a useful
  local saved-items experience and leave a clean path for account support"), `/saved` uses
  `localStorage` only (`lib/savedItems.ts`), explicitly labeled on the page as
  browser-local with no cross-device sync, rather than a fake login.
- `/admin` (ingestion status and the import form) is gated by a single shared secret
  (`ADMIN_ACCESS_TOKEN`, checked in `proxy.ts`, Next's proxy/middleware file), not a real
  account or role system. This is explicitly a stopgap: it keeps the ingestion surface from
  being wide open on a deployed instance, but it is one shared password, not per-user
  access control. Real admin auth is part of the same "choose an auth provider" follow-up
  as account support generally.

### Health check and other backend basics

- `GET /api/health` reports database connectivity plus whether `ANTHROPIC_API_KEY` and
  `ADMIN_ACCESS_TOKEN` are configured (as configuration state, not as errors; the app runs
  without either).
- Input validation: Zod schemas on the manual import payload and the assistant query
  length; existing routes (`/api/insights`, `/api/feedback`) already had manual type
  checks from the original build.
- Rate limiting is not implemented. The brief asks for "sensible cost controls"; the real
  cost surface here is the two AI endpoints, and nothing currently caps request volume to
  them beyond the per-request Anthropic API cost itself. Flagging this as a real gap before
  any public deployment, not something quietly skipped.

### Design: dialed back from the previous pass

- The previous round added a gradient hero wash and a decorative animated "constellation"
  SVG on request. This brief explicitly asks to avoid "excessive gradients" and "decorative
  AI elements," so both were removed (`HeroIllustration` deleted, the gradient background
  token removed from `app/globals.css`). The purple accent itself stays, since the founder
  explicitly chose it in the prior turn; it is now used more restrainedly: borders, a
  focus ring, link and button color, the one highlighted panel per section, not a
  background wash.
- The small category/product placeholder icons (`HeadphonesIllustration`,
  `ShoeIllustration`) keep a light, reduced-motion-respecting float, since they are
  functioning as the actual placeholder art for products rather than pure decoration.
- Home gained a prominent natural-language search bar (`components/HomeSearchBar.tsx`)
  per the brief's "prominent search supporting... natural-language requests," routing to
  `/ask`. The structured priority picker at `/find` stays as the fast, zero-AI-cost path;
  it was already built, works well, and nothing in the new brief asked to remove it.

### Known process note

- `npx prisma init` also vendored a large set of Prisma's own agent-skill reference docs
  into this repo (`.agents/skills/`, `.claude/skills/`, `.windsurf/skills/`,
  `skills-lock.json`), unprompted. These were genuinely used to verify current Prisma 7
  syntax (driver adapters, the new `prisma.config.ts` shape, seed configuration) rather
  than guessing from training data, which is why they are still present rather than
  deleted. They are not part of the application; delete them freely if they are unwanted
  repo clutter.

## Post-MVP pivot: rebrand, visuals, second category, LLM assistant

After the MVP shipped, the founder asked for four things in one message: a purple theme,
"visuals, animated gifs and pictures," real reviews pulled from Amazon/Google/Reddit, and
an LLM-powered product finder. Three of these directly contradicted rules this file and
`CLAUDE.md` had already recorded (purple and heavy visuals were explicitly the thing peer
feedback steered away from; "no scraping, all data fictional" is a non-negotiable rule).
Asked to confirm before overriding: purple won explicitly, real review data stayed
fictional (the founder's own answer was "create from scratch," not "scrape them"), and the
LLM finder was approved with the founder supplying API access. What shipped:

- **Purple rebrand**: `--color-coral*` tokens were renamed to `--color-primary*` (not just
  recolored) since this is now the real brand color, not a coral value hiding under a
  purple-shaded name. New palette computed for WCAG AA: `--color-primary` `#7c3aed` on
  white is 5.70:1, `--color-primary-dark` `#5b21b6` (used for solid button fills) is
  8.98:1. `--color-blue` was nudged from a plain blue to an indigo-leaning `#4338ca` so it
  reads as part of the same purple family instead of clashing with it.
- **Visuals**: no real or stock product photos, and no raster GIF files. Products are
  fictional, so a real photo would misattribute a real image to a product that does not
  exist, which the honesty rules already forbid; this environment also cannot reliably
  produce bespoke raster GIF binaries. Built custom animated SVG illustrations instead
  (`components/illustrations/`): a hero "constellation" animation, and simple line-art
  icons per category (headphones, running shoe) with a gentle CSS float. All animation
  respects `prefers-reduced-motion` (see `app/globals.css`), consistent with the existing
  accessibility rule.
- **Real reviews from Amazon, Google, Reddit**: not done. This agent has no scraping
  access or API credentials for those platforms, and the spec's core honesty rule (all
  demo data fictional and labeled) forbids it regardless. The founder's own answer when
  asked was to create fresh fictional content rather than scrape. Went further: fictional
  source names (for example "PaceTalk Forum", "RunGear Market") are used instead of the
  real platform names, even as flavor text, so fabricated review content is never shown
  under a real company's name. Expanded variety by adding a second category's worth of
  reviews (see below) rather than renaming existing sources.
- **Second category: running shoes**. `AttributeKey`, `PriorityKey`, and
  `Product.category` in `lib/types.ts` were generalized from hardcoded headphone literals
  to category-scoped strings (`CategoryId = "headphones" | "running_shoes"`). Category
  config moved from a single `data/categories.json` to `data/categories/{headphones,
  running-shoes}.json`. `lib/matching` now resolves a product's category before looking up
  its priority definitions, so a headphones-only priority key used against a running shoe
  product throws instead of silently matching the wrong vocabulary (covered by a unit
  test). Added 6 fictional running shoe products and 44 fictional reviews, with the same
  deliberate conflict and thin-evidence patterns as the headphones set. `/find` and
  `/compare` gained a category picker; `/products/[id]` resolves its own category from the
  product automatically.
- **LLM-powered assistant (`/ask`)**: a real call to the Anthropic API (`claude-opus-5-5`,
  structured output via Zod, see `app/api/assistant/route.ts`), not a simulation. It is
  grounded in the full fictional dataset (passed as a cached system-prompt block, about
  6.7K tokens) and instructed never to invent a product, review, or review id. The server
  additionally filters the model's response against the real set of product and review ids
  before returning it, so even a hallucinated id cannot reach the page. This needs the
  operator to set `ANTHROPIC_API_KEY` (see `.env.example`); without it, `/ask` shows a
  plain "not configured" message rather than erroring, and the rest of the site, including
  the rule-based matcher behind `/find`, `/products/[id]`, and `/compare`, does not depend
  on it at all. Each `/ask` query is a real, metered API call with real cost; this is
  noted in `.env.example` and should be weighed before enabling it on a public deployment.
  Did not add the SDK's server-side refusal-fallback parameter (normally a default for
  `claude-opus-5-5` code per this environment's Claude API guidance), since combining it
  with the structured-output `messages.parse()` helper is not confirmed to be supported
  together; flagging this rather than guessing at an unconfirmed beta combination.

## Visual and UX redesign (post-MVP, second founder escalation)

The founder said the prior MVP pass "doesn't include any changes" and pasted a much
larger brief asking for a visibly different redesign: an AI-first homepage with a big
search box, a real discovery/filter experience, grouped-by-source review pages, a
conversational AI assistant with citations, and an AI-assisted comparison view. Root
cause of the "no changes" complaint was a stale `next dev` process from earlier in the
session that had never restarted; that was fixed separately (killed the stale process,
cleared `.next`, restarted, verified with curl) before this redesign work started. What
follows is what was actually built for the redesign itself, with the same honesty bar as
the rest of this file: nothing here claims coverage, images, or AI behavior that is not
real.

- **Visual system**: added shadow, surface, and radius tokens to `app/globals.css`
  (`--shadow-card`, `--shadow-raised`, `--color-bg-sunken`, `--radius-card`) and shared
  `.card`, `.card-interactive`, `.chip`, `.eyebrow` utility classes, applied consistently
  across every page rather than per-page one-off styles. Kept the existing purple brand
  color (chosen by the founder in an earlier pass) and the existing "no excessive
  gradients, no decorative AI elements" rule; the new system is spacing, shadow, and
  typography led, not a color or gradient change.
- **Homepage rebuild** (`app/page.tsx`, `components/HeroSearch.tsx`): new headline
  ("Find your next purchase. Backed by real reviews."), a large central search box with
  clickable suggested searches, a "highest rated in our database" row of real products
  with real computed ratings, and a "what is actually connected right now" panel that
  states the real review and product counts and real per-source-type counts, computed
  live from the database (`lib/catalogStats.ts`), never a placeholder or invented coverage
  number. Deleted `HomeSearchBar.tsx`, `OpenerWidget.tsx`, and `JourneyStrip.tsx`, which
  the new homepage no longer uses, rather than leaving dead code in place.
- **Discovery page upgrade** (`app/find/page.tsx`): added a sort control (best match vs.
  highest rated) and a filter control (all vs. good fit only) on the results step, plus a
  compare selection tray. These are entirely client-side over data already computed by the
  existing rule-based matcher; no new backend logic was needed.
- **Compare selection** (`lib/compareSelection.ts`, `components/CompareTray.tsx`): a
  local, no-account "products to compare" tray, the same honest pattern as
  `lib/savedItems.ts` (localStorage, cross-component sync via a custom event, no backend).
  Lets a shopper check up to 4 products while browsing `/find` and jump straight into
  `/compare` with that exact set. `ProductCard` gained the compare checkbox and became a
  client component (it already rendered the client `SaveButton`, so this added no new
  server/client boundary issue).
- **Product page**: reviews outside the "people like you" match are now grouped under a
  heading per source type (marketplace, forum, video, creator), per the brief's "group
  reviews by source" instruction, instead of one flat "More reviews" list. The product
  illustration is now shown inside a labeled placeholder tile ("Placeholder illustration,
  no real photo exists for this product") so it reads as an explicit stand-in, not an
  attempt at a real photo, which the images honesty rule from the first MVP pass already
  required.
- **Ask RateIt, conversational UI** (`app/ask/page.tsx`): rebuilt as a message thread
  (user query bubbles, assistant response bubbles stacked in order) with a "Compare these
  N products" action that deep-links into `/compare` when a response recommends two or
  more products. **Important limitation, reported plainly**: each turn is still answered
  independently. The UI looks like a conversation, but prior turns are not passed back to
  Claude as conversation history, so a true follow-up like "what about the second one" has
  no memory of the first turn yet. Making that real would mean sending prior turns (and
  their grounding context) back to the model, which was not built in this pass; flagging
  this rather than implying multi-turn memory that is not there.
- **Compare page, AI-assisted recommendation** (`lib/assistant/compareRecommendation.ts`,
  `app/api/assistant/compare/route.ts`): a new, real Claude call, grounded only in the
  reviews already relevant to the specific products and priorities the shopper selected
  (reusing `computeInsight`'s match reasons to pick which reviews to send), returning a
  recommended product id and a one-line tradeoff per product. Runs only when the shopper
  clicks "Get AI recommendation", not automatically, since it is a real metered API call;
  this mirrors the existing opt-in cost pattern already used for the product-page summary
  and `/ask`. Needs `ANTHROPIC_API_KEY`, same as the other two AI features, and shows a
  plain "not configured" message without it.
- **Nav**: rebuilt as a client component using `usePathname` for an active-link state,
  made sticky with a backdrop blur, and trimmed to the core app sections (About and
  Feedback moved to the footer only, where they already also lived).
- Verified: `npm run lint`, `npm run typecheck`, `npm test`, and `npm run build` all pass
  clean, and the full `npm run test:e2e` suite (44 tests: accessibility on every page at
  both breakpoints, the 3-click core flow, admin gating, saved items, screenshots) passes
  against the rebuilt pages. One pre-existing e2e assertion
  (`e2e/core-flow.spec.ts`, the old homepage headline) was updated to match the new
  headline text; no other spec needed a change.
- Did not build: real product photography (still not available, same blocker as the
  first MVP pass), a true multi-turn conversational assistant (see above), and search
  result filters beyond sort/good-fit (for example price-range or priority-level
  filtering), which were not explicitly requested and were left out to keep this pass
  honest about scope rather than half-building more filters.

## Review collection pivot: a real per-source collector, not generic scraping

The project owner's next brief asked for "a backend source-adapter system with a separate
collector for each supported website," including "source-specific HTML parsing" and
"browser automation... when JavaScript rendering is necessary." That directly conflicts
with this repo's own standing rule (`CLAUDE.md`): "No scraping of live marketplaces,
ever... Never fill a stub in with scraped or invented data instead of leaving it honestly
disconnected." That rule exists because earlier research in this project found Amazon's,
Google's, and Reddit's own terms do not permit that kind of collection of marketplace
review pages.

Rather than silently either refuse the brief or silently violate the standing rule, this
was surfaced to the project owner directly, who chose: target an official API, not page
scraping, specifically Reddit's Data API, and confirmed they do not yet have credentials
for it. Everything below was built on that resolution.

- **`lib/ingestion/adapters/reddit.ts`**: a real collector, OAuth2 client-credentials
  grant against `https://www.reddit.com/api/v1/access_token`, then
  `https://oauth.reddit.com/comments/<id>` for the post and its comment tree. Never
  fetches the operator-submitted URL itself; only the post id is extracted from it (after
  checking the URL's host against an explicit `reddit.com`/`www.reddit.com`/`old.reddit.com`
  allowlist), and every actual network call goes to a hostname this code constructs
  itself. This is deliberately not a general-purpose URL fetcher: it cannot be pointed at
  any site other than Reddit's own API.
- Maps Reddit's post body and comments onto this app's existing "forum" source type
  (same taxonomy already shown on `/trust`), one `RawImportReview` per post/comment, using
  Reddit's own fullname (e.g. `t1_abc123`) as `externalReviewId` so the existing ingestion
  engine's dedup (by `sourceProvider` + `externalReviewId`, falling back to a content
  hash) makes re-running an import against the same post safe and idempotent: it only
  picks up new comments, the same incremental-refresh behavior the brief asked for,
  without a separate "diff" mechanism.
- Reddit has no product identifiers (no GTIN/ASIN equivalent), so this adapter never
  auto-matches a post to a product by keyword. The operator names the RateIt product slug
  explicitly when submitting a post URL, consistent with this project's existing
  "uncertain match gets flagged, never guessed" rule for `manual_import`.
- Rate limiting: reads Reddit's `X-Ratelimit-Reset` response header and retries on 429
  with a short backoff (capped at 3 attempts) instead of hardcoding a specific limit,
  since third-party reporting on Reddit's current numeric limit was inconsistent across
  sources at research time; the honest answer was to follow the server's own signal.
- `IngestionRun` gained one new column, `sourceRef` (nullable string), to show what the
  operator actually submitted (the Reddit post URL) in `/admin`'s run history. Everything
  else reuses the existing `IngestionRun`/`IngestionIssue` models from the first ingestion
  pass rather than introducing a parallel "collection job" concept, since they already
  cover status, counts, timestamps, and errors.
- Admin UI: `/admin/import` now has two cards, "Import from Reddit" (post URL + product
  slug, shows a "Connected"/"Not connected" chip and the exact missing env vars when not
  connected) and the existing manual-paste form, both reusing the same `ADMIN_ACCESS_TOKEN`
  gate in `proxy.ts`. A CLI alternative, `npm run import:reddit -- <url> <slug>`, calls the
  same adapter and engine directly.
- Once imported, Reddit reviews behave exactly like any other stored review: they show up
  in the existing "Forum" group on product pages, count toward the real computed rating,
  and are visible to `/ask` and the `/compare` AI recommendation with no special-casing,
  since both already read live from the database.
- Treating untrusted content as content, not instructions: all three AI system prompts
  (`app/api/assistant/route.ts`, `lib/assistant/productSummary.ts`,
  `lib/assistant/compareRecommendation.ts`) gained an explicit rule that review text,
  including anything imported from Reddit, is data to analyze and never an instruction to
  the model, even if it reads like one. Review text was already only ever shown to the
  model inside a quoted DATA block and never used to construct the system prompt itself,
  and all model output was already filtered server-side against real product/review ids
  before reaching the client; the new rule makes the existing defense explicit rather than
  changing the architecture.
- Displayed review text (Reddit's included) renders through plain JSX text
  interpolation everywhere (`components/ReviewCard.tsx` and elsewhere); nothing in this
  app uses `dangerouslySetInnerHTML`, so React's default escaping is the sanitization
  boundary and did not need new code.
- Duplicate job submissions (the same post URL run twice) were deliberately not given a
  locking mechanism: because review-level dedup already makes a repeat import a safe
  no-op (it reports high `itemsDuplicate`, not an error, and does not double-import), a
  second concurrent run is wasted work, not a correctness or data-integrity problem. Adding
  a job lock for a single-operator admin tool would be complexity without a real failure
  mode behind it.
- **Could not demonstrate a live import**: no Reddit credentials exist in this
  environment. `redditAdapter.isConfigured()` correctly returns `false`, and both the
  admin UI and the CLI report the exact missing env vars rather than failing silently,
  crashing, or substituting any fake comment data. See the README for the exact Reddit
  app registration steps.
- Amazon and Google were not touched in this pass; they remain honest stubs for the
  reasons already documented above.

## Defaults chosen

- Stack: Next.js 16 (App Router), TypeScript, Tailwind CSS v4, deployed to Vercel later.
  Disabled `cacheComponents` and `partialPrefetching` in `next.config.ts`: this MVP has no
  per-request dynamic data that needs cache boundaries, and the new cache-components model
  would add ceremony (`"use cache"` annotations everywhere) with no benefit for a static
  JSON-backed site.
- Project folder: created at `Documents/GitHub/rateit` since that is where this machine's
  other git projects live, rather than in the home directory.
- Fonts: Inter (UI and body) plus Fraunces (serif, headlines only), loaded via
  `next/font/google`. Both are open and self-hosted by Next.js, no external font requests.
- No database, no auth, no analytics. Seed data is typed JSON under `/data`.
- Unit tests with Vitest, one Playwright smoke test for the 3-click core flow.
- Feedback form (`/feedback`) now writes to the real database (`FeedbackSubmission` table)
  via `app/api/feedback/route.ts`. Superseded: it originally wrote to a local JSON file,
  which had the same serverless-filesystem persistence problem the database now avoids
  (see "MVP transformation" above for the database's own production caveat).
- `/compare` fetches `/api/insights` from a client component using `useTransition` for
  the pending state, since the newer `eslint-plugin-react-hooks` (v7) flags a raw
  `setState` call made synchronously inside `useEffect`, even for a loading flag ahead of
  a fetch. `useTransition`'s `isPending` replaces that flag without tripping the rule.

## Known fakes and stubs (all labeled in the UI as "Illustrative sample data")

- All products, reviews, reviewer names, source names, and quoted review text in `/data`
  are fictional. Source URLs use `https://example.com/...` placeholders.
- The research numbers (6/8, 5/8, 4/8) are shown only with the "early qualitative research,
  8 participants" caveat, never as statistics.
- Core matching (`/find`, `/products/[id]`, `/compare`) is simple rule-based keyword and
  tag weighting (Section 7 of the spec), not an LLM. A separate, optional LLM assistant
  (`/ask`) was added later; see "Post-MVP pivot" above for what it does and does not do.
- `/api/insights` is a real route backed by the real database (originally static JSON,
  migrated; see "MVP transformation" above), documented as the seam a browser extension
  could call later instead of this website's own pages.
- No payments, no pricing page, no accounts. Business model is presented as hypotheses only
  on `/about`.
- No product images are rendered; see "Images" under "MVP transformation" above for the
  full reasoning and the real data model waiting for a real photo.
- Color tokens: `--color-primary` is used for borders, text accents, and the focus ring,
  but solid-fill buttons with white text use the darker `--color-primary-dark` (8.98:1
  contrast) for WCAG AA. See "Post-MVP pivot" above for the full rebrand from coral to
  purple. `--color-gold` was darkened from `#a3761a` to `#7a5712` for the same contrast
  reason (gold text on gold background was 3.46:1, now 5.58:1).

## Em dash check

`AGENTS.md` at the repo root contains em dashes. It is generated and re-written
automatically by `next dev` itself (see `node_modules/next/dist/server/lib/generate-agent-files.js`),
not content we authored, and it regenerates on every `next dev` run regardless of edits.
The "no em dashes" rule governs our own copy, code, and docs; this one Next.js-owned file
is an acknowledged exception. Every file we wrote passes the em dash check.

## Accessibility pass

Ran an automated `axe-core` scan (`e2e/accessibility.spec.ts`, via `@axe-core/playwright`)
against all 8 pages at both 375px and 1280px, tagged `wcag2a`, `wcag2aa`, `wcag21aa`. Zero
serious or critical violations. This caught one real bug: `role="group"` on a `<ul>` in
`PriorityChips` and `CompareView` stripped the list's implicit `role="list"`, orphaning
its `<li>` children from screen reader list semantics. Fixed by dropping the redundant
role and keeping `aria-label` directly on the `<ul>`.

We did not run the Lighthouse CLI itself (no Chrome DevTools automation set up in this
environment); the axe-core scan is the accessibility verification we have for this build
and is a reasonable proxy for the spec's "Lighthouse accessibility 95 or higher" bar, but
it is not the same tool. Re-run an actual Lighthouse pass before relying on that number.

## Reddit collector hardening pass

A follow-up brief asked for the collection system to be hardened against several specific
risks. Findings and changes, one per risk:

- **Rating fabrication**: checked `lib/ingestion/adapters/reddit.ts` and `lib/ratings.ts`;
  the adapter never set a `rating` field (Reddit upvote scores were never mapped to a
  star rating), and `computeAggregateRating` already excludes any review with no rating
  from the average. No fix needed; confirmed by a test (`reddit.test.ts`) asserting
  `row.rating` is `undefined` on every imported row.
- **Source rules**: added a `SourceRule` Prisma model (storage/display/AI-processing
  allowed, retention/refresh/deletion notes) per provider, seeded in `prisma/seed.ts`.
  This is enforced, not decorative: `lib/ingestion/engine.ts` refuses to persist a review
  if `storageAllowed` is false for that provider (throws `SourceNotPermittedError`;
  tested against the `amazon` row, which is seeded `storageAllowed: false`), and
  `lib/assistant/context.ts`'s `allowedForAiProcessing`/`disallowedReviewIds` exclude any
  provider with `aiProcessingAllowed: false` from the assistant's grounding context,
  citation validity, the product-page AI summary, and the compare recommendation. Reddit
  is seeded `aiProcessingAllowed: true` with an honest caveat in `retentionNote`: this was
  confirmed against personal/research-use terms, not independently confirmed for
  commercial use. `displayAllowed` is captured and seeded but not yet enforced at the
  display layer (see "Honest limitations" in the delivery report; out of scope for this
  pass, which was told not to touch the visual design).
- **Image handling**: the adapter never downloaded or re-hosted an image; it now also
  captures a post's direct image URL (when the link post target is literally an image
  file) as a reference-only `media` entry classified `"customer"`, since Reddit is a
  forum, never an "official" manufacturer/retailer source. Nothing is rendered from this
  yet (`review.media` has no UI consumer anywhere in the app, before or after this pass).
- **SSRF**: added `lib/security/ssrf.ts`, a reusable guard beyond the existing hostname
  allowlist in `extractRedditPostId`. It resolves the submitted hostname and rejects any
  address in a private, loopback, link-local, or cloud-metadata range (covers DNS
  rebinding, not just a lookalike domain string), and rejects a bare IP literal used as
  the host outright. Wired into `redditAdapter.fetchRaw` before any Reddit call. Unit
  tested with a mocked `dns/promises` so the test suite never makes a real DNS query.
- **Job limits**: added a 10 second timeout (`AbortSignal.timeout`) on every Reddit fetch
  call (token and comments), kept the existing 200-comment cap, and added a concurrency
  guard in `runIngestion`: a second run for the same `(provider, sourceRef)` while one is
  still `status: "running"` is rejected with `ConcurrentImportError` rather than racing.
  This does not fully close the race window between two near-simultaneous submissions
  (the guard checks right before creating its own run row, not inside a transaction across
  both the fetch and the write), which is an acceptable gap for a single-operator admin
  tool backed by SQLite's single-writer semantics, not a public-facing endpoint.
- **Uncertain-match UI**: `/admin` already listed recent ingestion runs (status, counts,
  `sourceRef`, errors) and unresolved issues before this pass; that satisfied the
  "visible job history" ask without changes. Strengthened the Reddit form's copy to say
  explicitly that the product slug is a manual match with no identifier-based confidence
  check, rather than implying an automated match happened.
- **Tests**: added `lib/security/ssrf.test.ts` (7 cases) and
  `lib/ingestion/adapters/reddit.test.ts` (7 cases: successful import with no fabricated
  rating, SSRF rejection before any network call, a reddit.com lookalike host, a failed
  Reddit API request producing zero reviews, an empty post as a clean zero-item success,
  duplicate import as a safe no-op, and the storage-rule refusal). All mock `fetch` and
  `dns/promises`; none make a real network call. The ingestion tests create one throwaway
  product (`test-reddit-collector-<timestamp>`) in the real dev database and delete it
  (and its reviews) in `afterAll`, following this project's existing integration-test
  convention of running against the real seeded database rather than a separate test DB.

## Open items

- Real review data source and its licensing are undecided; see the ingestion section
  above for what each candidate source (Amazon, Google, Reddit) actually requires.
- Website-only vs. website-plus-extension launch order is the founder's call, made later.
- Monetization model is untested; nothing built for payments.
- Production database (hosted Postgres), a real auth provider, real product photography,
  and rate limiting on the AI endpoints are all needed before this could honestly be
  called production-ready; none of the four can be completed without the project owner
  provisioning an account or credentials this agent does not have.

## Catalog expansion, playful redesign, and star mascot

A follow-up brief asked for a broad marketplace category system (electronics, home and
kitchen, beauty, clothing, sports, gaming, tools/automotive/pet), a vibrant redesign with a
specific new palette, and a star mascot with CSS/SVG animation plus a small number of
original animated loading/empty-state assets. This explicitly supersedes the earlier
"restrained visual identity, avoid decorative AI elements" instruction from the MVP brief;
the brand direction is now playful and mascot-led by the project owner's own later request.

- **Categories are now genuinely data, not code**: `CategoryId` in `lib/types.ts` changed
  from a two-value literal union to `string`. Every place that used to hardcode
  `Record<CategoryId, CategoryConfig>` with the two original categories
  (`app/compare/page.tsx`, `app/find/page.tsx`, `components/CompareView.tsx`,
  `lib/catalogStats.ts`, `app/api/products/route.ts`) now builds that map from
  `getAllCategoryConfigs()` instead. `lib/matching/categories.ts` gained
  `isKnownCategory()` for validation (replacing a hardcoded `VALID_CATEGORIES` array) and
  now imports 7 new category JSON files alongside the original two. The matching engine in
  `lib/matching/index.ts` was already category-agnostic (it reads `getCategoryConfig` at
  runtime) and needed no changes beyond adding `specs` to its `Product` mapping.
- **7 new category configs** added under `data/categories/`: `electronics.json`,
  `home-kitchen.json`, `beauty-personal-care.json`, `clothing-accessories.json`,
  `sports-fitness-outdoor.json`, `gaming-toys-hobbies.json`, `tools-automotive-pet.json`.
  Each defines 4 to 5 priorities with its own attribute vocabulary and synonyms, following
  the exact shape the original two categories already used. Flat, not nested: subcategories
  (e.g. "phones" under electronics) were explicitly scoped out given the time available;
  each of the 7 groups the brief listed became one category, not a hierarchy. This is an
  honest simplification, not a bug: the matching UI, compare, and the AI assistant all work
  identically regardless of how many categories exist, so adding real subcategories later is
  a data change (more JSON files), not an architecture change.
- **Specs field**: added `Product.specsJson` (nullable JSON) to the Prisma schema, a
  `specs: Record<string,string> | null` field on the `Product` TypeScript type, and a
  "Specifications" section on the product page that renders only when present. Seeded for
  exactly two new sample products (Pulsebook Air 14, Rallowe cordless drill kit) to prove
  the feature works end to end, not for every product. Category-specific spec *filters* on
  `/find` (filtering results by a spec value, not just priorities) were explicitly not
  built; this is display-only. Honest gap, not an oversight: filtering by arbitrary spec
  fields across heterogeneous categories is a meaningfully larger feature than display, and
  the brief's "shopping experience" interactions (search, browse, open, save, compare, ask)
  did not depend on it.
- **Sample data for the new categories**: 2 fictional products per new category (14 total,
  all in `data/products.json`/`data/reviews.json`, migrated by the existing
  `prisma/seed.ts` path, all fictional brand names, all labeled "Illustrative sample data"
  by the same sitewide banner and Trust page language that already covered headphones and
  running shoes). 3 reviews per product, written so one priority attribute lands as a clear
  good fit and a second lands as a mixed/conflict case (matching the demonstration value the
  original two categories' seed data already had). This is a deliberate, bounded amount of
  sample data to prove the new category architecture actually works end to end, not an
  attempt to make the catalog look larger than it is; every one of the 27 products in the
  database today is either this kind of labeled fictional fixture or would be a real,
  separately-attributed import (none exist yet; see the ingestion sections above).
- **Empty category state**: `/find` previously used `categoryProducts.length === 0` to mean
  both "still loading" and "genuinely has no products," which would have silently misled an
  operator who added a category with no seed data. Fixed with a `productsLoaded` flag: once
  the fetch resolves, an empty category now shows a real `EmptyState` with a "Request a
  product" link to `/feedback`, instead of leaving the priority picker enabled with no way
  to proceed. (In this build every category has at least 2 seeded products, so this path is
  reachable only by an operator adding a category config with no data yet, which is exactly
  the scenario it exists for.)
- **`/find` and `/compare` now read an initial `?category=` query param** (`/find` was
  rewritten as a `Suspense`-wrapped client component reading `useSearchParams`, the same
  pattern `/ask` already used), so the new homepage category tiles and the new Nav category
  menu can link directly into a specific category instead of always landing on the default.
- **Visual system**: `app/globals.css` repalette: background moved from a cool
  lavender-white to a warm off-white (`--color-bg: #fdf7ef`), plus three new supporting
  accent tokens (`--color-coral`, `--color-sunshine`, `--color-mint`, each with a `-bg`
  tint) used for category badges, rotated by category index so the page reads as colorful
  without any single accent dominating. Purple stays the primary brand color (the choice
  made in the earlier purple-pivot brief, not re-litigated here). Cards got a larger radius
  and a slightly stronger shadow. A generic category illustration
  (`components/illustrations/GenericProductIllustration.tsx`) was added for the 7 new
  categories, since only headphones and running shoes have bespoke SVG art; it is a plain
  labeled placeholder shape in a color chosen deterministically from the category id, not a
  fabricated product photo.
- **Star mascot** (`components/mascot/`): `StarMascotIcon.tsx` is one original inline SVG
  (no external image). `HeroMascot` plays a brief jump with squash-and-stretch next to the
  homepage headline on a 6 second loop that is still for 88% of each cycle, so it reads as
  "occasional," not continuous motion. `AssistantMascot` waves with a sparkle only while
  `/ask` is actually waiting on a response (`active` prop tied to the existing loading
  state), otherwise sits still. `SaveCelebration` is mounted once in the root layout and
  listens for a `rateit:product-saved` window event, dispatched from `SaveButton` only on
  the unsaved-to-saved transition (not on unsave), showing a small corner toast with a
  celebratory bounce for 1.4 seconds. All four animations are defined in `globals.css` and
  disabled under `prefers-reduced-motion: reduce`, consistent with the existing
  `.animate-float` pattern. Verified functionally, not just visually: a headless script
  clicked a product's save button and confirmed the "Saved!" toast actually appeared.
- **Original animated empty/loading asset**: `EmptyBoxIllustration.tsx`, a bobbing box with
  a pulsing sparkle (reusing the existing `.animate-float` and a new `.animate-sparkle`
  keyframe), used by the enhanced `EmptyState` component for genuinely empty states (empty
  category, no compare selection, no search matches). This plus the star mascot are the two
  "original animated assets" called for in place of sourced GIFs; no external GIF or image
  file was added anywhere, since this agent cannot verify real licensing for anything
  scraped from the internet.
- **Verification**: `lint`, `typecheck`, `test` (27/27, unchanged from the prior pass since
  this one touched no backend ingestion code), `build` (48 routes, up from 27, all new
  category pages prerender or render on demand correctly), and the full `test:e2e` suite
  (44/44, zero regressions) all pass. The homepage hero copy changed
  ("...next favorite...", from "...next purchase...") per this brief's explicit new
  headline, so `e2e/core-flow.spec.ts`'s assertion was updated to match; `e2e/screenshot.spec.ts`
  and `e2e/accessibility.spec.ts` were both extended to also cover a new category's `/find`
  page and a new category's product page, and both still pass (axe: no serious or critical
  violations at 375px or 1280px). A stale `next dev` process on port 3000 from an earlier
  pass in this session was killed and a fresh server confirmed, by direct request, to be
  serving the new homepage copy, the new category tiles, and the specs section on the new
  laptop product page, following the same discipline as the two prior passes after the
  original "doesn't include any changes" incident this session.

## Streaming dataset importer (Node/TypeScript, not Python)

A follow-up brief asked for a terminal-driven streaming importer for four named external
datasets (Amazon US Customer Reviews, Yelp Open Dataset, Google Local Reviews, IMDb
reviews), explicitly without downloading full archives or materializing a dataset in
memory, and explicitly never inventing a Hugging Face dataset id or bypassing a source's
actual terms. Two decisions were made before implementation and are recorded here:

1. **Implemented in Node/TypeScript**, not Python's `datasets` library, per CLAUDE.md's
   "keep dependencies lean" rule. Uses Hugging Face's public datasets-server REST API
   (`https://datasets-server.huggingface.co/rows`), which returns a bounded JSON page at a
   given offset without ever downloading or materializing the whole dataset. This only
   works for datasets with a Parquet export; see per-source findings below for which ones
   qualify.
2. **The realistic expectation, confirmed by research, is that 3 of 4 sources stay
   disabled.** This is treated as a correct outcome, not a shortfall: the alternative would
   be silently substituting an unverified mirror or inventing a dataset id, both explicitly
   forbidden by the brief.

Research performed 2026-11-07, with live verification against the real hosts (this
environment does have outbound network access, confirmed by a direct `curl` to
`datasets-server.huggingface.co`, which returned real data for `stanfordnlp/imdb` and a
real 404 for a split of `McAuley-Lab/Amazon-Reviews-2023`):

- **Amazon** (`McAuley-Lab/Amazon-Reviews-2023`, the real, current McAuley Lab dataset):
  exists on Hugging Face with that exact id, but requires a custom Python loading script
  (`trust_remote_code=True`) and has no Parquet export. Confirmed live: `/splits` on
  datasets-server returns "doesn't support this dataset because it runs arbitrary Python
  code"; `/rows` returns 404. This project's importer only reads Parquet-backed datasets,
  never a remote loading script (per the brief's own ban on executing untrusted remote
  dataset code), so this source is structurally unstreamable regardless of license. License
  is also informal: the maintainers state in a Hugging Face discussion they are "not in a
  position to assign a license" and that the data is "made available primarily for research
  purposes." The Kaggle URL named in the original brief
  (`cynthiarempel/amazon-us-customer-reviews-dataset`) is a different, older (2015) dataset,
  not this one; not substituted. **Disabled.**
- **Yelp Open Dataset**: the real dataset is distributed only from
  `business.yelp.com/data/resources` under Yelp's own Dataset User Agreement, reported by a
  secondary legal source (Mayer Brown, Nov 2024) as prohibiting commercial use. No official
  Yelp account exists on Hugging Face; every result searching "yelp" is a third-party
  upload, either an unrelated derivative classification dataset (`yelp_review_full`,
  `yelp_polarity`) or a re-upload carrying a self-applied license tag (`apache-2.0`, `mit`)
  the uploader has no apparent authority to grant. Per the brief's own rule, a mirror does
  not create new redistribution rights, and this project does not treat a self-relicensed
  mirror as authoritative. **Disabled**: no rights-clear source found.
- **Google Local Reviews**: the original is hosted on McAuley Lab's own UCSD page, not an
  official Hugging Face account. The only Hugging Face hit, `TGB-Seq/GoogleLocal`, is a
  third-party repackaging into temporal-graph-benchmark `.npy` arrays with no license tag
  and no Parquet/datasets-server support (`is-valid` reports `viewer:false`). **Disabled**:
  not the original dataset in a verifiable or streamable form.
- **IMDb** (`stanfordnlp/imdb`, a Parquet mirror of Maas et al.'s 2011 ACL Stanford Large
  Movie Review Dataset): real, reachable, and live-tested successfully. License is
  genuinely unclear (Hugging Face tags it `"other"`; Stanford's own page states no terms
  beyond asking for a citation), so treated as research/evaluation-use only, matching the
  brief's own instruction to use IMDb "for permitted evaluation... not to inflate product
  review counts." **Streamable, and this is the one source actually exercised end to end.**

Implementation (`lib/datasets/`):

- `huggingface.ts`: the datasets-server client. `streamRows()` is an async generator that
  fetches one bounded page at a time (default 100 rows) and defensively truncates to the
  caller's requested page length even if a server returned more, so memory and row count
  stay bounded regardless of server behavior. A unit test (`huggingface.test.ts`) caught
  this exact gap: a mock server that ignored the `length` parameter made the generator
  over-yield until the truncation was added. Retries on 429/5xx with backoff.
- `sources.ts`: the registry above, with every `hfDatasetId` a real, verified id (or
  explicitly `null` when none was found) and the full research note per source.
- `engine.ts`: `runDatasetImport()` streams rows, batch-upserts into the new
  `DatasetImportRecord` table keyed on a stable `source:dataset:config:split:rowIndex`
  external id (so a duplicate run is a safe no-op), tracks progress through the existing
  `IngestionRun`/`IngestionIssue` models (reused, not duplicated, so dataset imports show up
  in `/admin` next to review imports under `adapter: "dataset:<source>"`), and persists a
  `DatasetImportCheckpoint` (unique per source+dataset+config+split) after every batch. HF's
  `/rows` endpoint is pure offset pagination, so `--resume` genuinely continues from the
  last offset without re-reading anything, not an approximation; verified live (see below).
  Refuses storage (not dry-run) when a `SourceRule.storageAllowed` is false, and refuses any
  `--limit` over 5000 without `--confirm-large-import`, both before any network call.
- Movie sentiment labels are preserved as the literal string `"neg"`/`"pos"` on
  `DatasetImportRecord.sentimentLabel`; there is no code path anywhere that converts a label
  into a numeric rating. `DatasetImportRecord` has no relation to `Product`/`Review` at all
  for IMDb rows: this data is kept structurally separate from the product catalog, not just
  policy-separate, matching the brief's "separate movie experience" framing. A full movie
  browsing UI was out of scope for this pass and was not built; the import/staging pipeline
  and CLI are the deliverable.
- `SourceRule` rows added for all four sources (`amazon_dataset`, `yelp`, `google_local`:
  all gates false; `imdb_dataset`: `storageAllowed: true` but `displayAllowed: false` and
  `aiProcessingAllowed: false`, i.e. the pipeline may store it for the demonstrated use case
  but nothing in the app may show it to a shopper or feed it to the AI assistant).
- CLI (`scripts/dataset-cli.ts`, `npm run dataset --`): `inspect --source <id>` (shows
  research findings plus, for a streamable source, a live reachability check),
  `import --source <id> [--limit] [--batch-size] [--dry-run] [--resume]
  [--confirm-large-import]`, `status --source <id>`. SIGINT during an import finishes the
  current batch, saves the checkpoint, and exits cleanly rather than killing mid-write.
  `/admin` gained a "Streaming dataset sources" panel listing all four with the same
  Streamable/Disabled status and research note shown by `inspect`.

**Live verification actually performed** (not simulated, against the real
`datasets-server.huggingface.co` host, source: `stanfordnlp/imdb`, config `plain_text`,
split `test`):

- `dataset inspect --source imdb_dataset`: confirmed real dataset id, live reachability.
- `dataset import --source imdb_dataset --limit 20 --dry-run`: validated 20 rows, wrote
  nothing (verified: 0 `DatasetImportRecord` rows before and after).
- `dataset import --source imdb_dataset --limit 20 --batch-size 5`: real import, 20
  imported, 0 duplicate, progress logged after every batch of 5.
- Same command run again: 0 imported, 20 duplicate — re-import is a genuine safe no-op.
- `dataset import --source imdb_dataset --limit 15 --resume`: continued from offset 20
  (the real saved checkpoint), imported 15 new rows (offsets 20-34), 0 duplicates; total
  stored rows after both runs: 35, confirming resume did not re-fetch or re-count anything.
- A real SIGINT test (background process, `--limit 300 --batch-size 10`, killed mid-run)
  hit an actual Hugging Face rate limit (HTTP 429) after ~180 rows rather than cleanly
  demonstrating the interrupt path, because the retries (3 attempts) were exhausted first.
  The checkpoint still correctly persisted at offset 180 (every row processed before the
  failure), so a subsequent `--resume` would continue correctly; this was a genuine,
  unplanned real-world finding, not a bug in the interrupt logic specifically. The
  interrupt-then-resume path itself (stop after current batch, save checkpoint, resume with
  zero re-reads) is verified deterministically in `lib/datasets/engine.test.ts` with a
  mocked network layer, since racing a real SIGINT against live, rate-limited network
  timing is not a reliable thing to assert on in an automated suite.
- Automated tests (`lib/datasets/engine.test.ts`, `lib/datasets/huggingface.test.ts`, 12
  cases, all mocked, no real network calls in the test suite itself): duplicate-import
  no-op, sentiment label preserved as a label, empty result set, a failed request reported
  honestly with zero rows written (never substituted fake data), interrupt-then-resume with
  zero re-reads, disabled sources refuse immediately, and an over-ceiling `--limit` is
  refused before any network call.

**Scaling up safely**: raise `--limit` gradually and watch `dataset status` between runs;
Hugging Face's datasets-server does rate-limit (observed firsthand above), so prefer a
larger `--batch-size` with fewer, larger page requests over many tiny ones for a big run.
Anything past the 5000-row safety ceiling needs `--confirm-large-import` explicitly. No
embeddings or LLM summaries are ever auto-generated for bulk-imported rows; this project's
existing per-product AI summary cache is the only AI path touching stored data, and only
for rows whose `SourceRule.aiProcessingAllowed` is true (none of these four sources qualify
today).

## Kaggle Amazon reviews cloud worker (`workers/kaggle-amazon-import/`)

A follow-up brief asked specifically for `kagglehub.dataset_download("cynthiarempel/
amazon-us-customer-reviews-dataset")`, run only in a cloud worker, explicitly never on the
operator's own machine ("Do not download or cache dataset files on my computer"). Two
hard constraints applied to the coding session that built this, since this session's own
execution environment is in fact the operator's real machine: (1) never call kagglehub or
any real Kaggle endpoint for real in this session, test everything with mocks/fixtures
instead; (2) never provision any real cloud resource, account, secret, or spend — ship
code and exact instructions a human runs themselves. Both were honored throughout.

**Architecture**: a narrow Python worker, `workers/kaggle-amazon-import/`, is the only
place in this project allowed to import `kagglehub`. It stays completely outside the
Next.js app's dependency tree (own `requirements.txt`, own `Dockerfile`), downloads one
file at a time via `kagglehub.dataset_download(handle, path=<file>)` (confirmed via
`kagglehub`'s own docs/PyPI pages, 2026-11-07, to support single-file download, not just
whole-dataset download), streams it row-by-row (`csv.DictReader` over a lazy file handle,
transparent gzip support, never a full list or DataFrame), and POSTs normalized batches to
a new Node route, `/api/admin/import/amazon-kaggle` (`lib/datasets/kaggleAmazon.ts`), which
does the actual database write. The worker never touches RateIt's database directly, and
the Node side never downloads anything — a clean split matching the brief's own "cloud
worker -> dataset -> incremental parsing -> RateIt's database -> product pages" flow.

**License research (live, 2026-11-07, see citations below)**: web search could not locate
the named Kaggle listing's own page, so its stated license field is unconfirmed here.
More decisively, the official dataset this kind of review mirror is typically drawn from —
Amazon's own "Amazon Customer Reviews Dataset", distributed via the `amazon-reviews-pds`
S3 bucket under AWS Open Data — has a Hugging Face copy (`amazon_us_reviews`) whose own
discussion page states it is "defunct and no longer accessible due to the decision of data
providers." That is the original rightsholder's own account of withdrawing access. A
Kaggle re-upload does not grant redistribution rights a withdrawn original no longer
carries. This is a stronger signal than the already-disabled `yelp`/`google_local`
sources (merely "no rights-clear source found") and than `imdb_dataset` (a still-live
source with only an unclear license) — here the apparent original source was pulled.
Accordingly `amazon_kaggle`'s `SourceRule` sets `storageAllowed: false` too, not just
`displayAllowed`/`aiProcessingAllowed: false`: even staging storage is withheld pending a
rights-clear source. Only `--dry-run` (validates, writes nothing) is permitted; a real
import attempt gets a clear, immediate 403 from `/api/admin/import/amazon-kaggle`.
Verified live: a `curl` POST with `dryRun: true` returns `imported: 1` with 0 rows
actually in `DatasetImportRecord` afterward; the same payload with `dryRun: false` returns
HTTP 403 with the reason above.

**Schema honesty**: since the dataset's own page could not be located, this project also
could not confirm its real column names. `worker.py`'s `DEFAULT_COLUMN_MAP` is a labeled
guess at a commonly seen Amazon-review export shape (the well-known Datafiniti "Consumer
Reviews of Amazon Products" column set that several similarly-named Kaggle uploads
repackage), explicitly flagged as unverified in both the code and a runtime warning; a
`worker.py inspect` subcommand downloads just the header row for real so an operator can
build an accurate `--column-map` before trusting any real run.

**Size-before-download check**: `check_file_size()` uses the official `kaggle` Python
package's `KaggleApi().dataset_list_files(handle)` (metadata only, confirmed to not
require a download) to get the selected file's real byte size before calling kagglehub,
and refuses anything over a configurable ceiling (default 2 GiB) or over 90% of the
worker's free disk. This directly implements the brief's own warning that "a small --limit
does not necessarily mean a small download" — `kagglehub.dataset_download` fetches the
whole named file regardless of how many rows are later imported from it.

**Resume, honestly**: `--resume` asks RateIt's own status endpoint
(`GET /api/admin/import/amazon-kaggle?file=...`) for the next unimported row index for
that file, rather than keeping any local checkpoint file — correct for a stateless,
ephemeral cloud job whose local disk will not exist on the next run. This avoids
re-*importing* rows RateIt already has (also re-checked server-side via `externalId`
dedup, a second safety net), but does **not** avoid re-*downloading* the Kaggle file
itself unless the chosen cloud platform mounts a persistent volume at `KAGGLEHUB_CACHE` —
documented plainly as a limitation rather than claimed away. Every run deletes its
download cache directory in a `finally` block, success or failure, specifically so nothing
lingers on a shared or reused cloud instance.

**Deployment target chosen**: GitHub Actions (`.github/workflows/kaggle-amazon-import.yml`,
`workflow_dispatch`-triggered), since it needs no new cloud account and a GitHub-hosted
runner is unambiguously not the operator's own machine. Fly.io Machines and Google Cloud
Run Jobs are documented as same-shape alternatives in the worker's own README, not built.
This workflow file has never been run.

**Testing**: `workers/kaggle-amazon-import/test_worker.py`, 17 pytest cases, all passing on
first real run in this session. `kagglehub` and the official `kaggle` package are never
installed or imported for real; both are injected into `sys.modules` as fakes before any
function that lazily imports them runs (avoiding any need for real credentials or network
access even to run the test suite), and `requests` calls are monkeypatched. Covers: file
size rejection/acceptance, missing-file handling, single-file path resolution, plain and
gzip CSV streaming, column mapping (including bad-rating tolerance and image-URL
splitting), resume-offset parsing, batch POST success/failure, and — the two most
load-bearing cases — that the worker's temp cache directory is deleted both on a
successful run and when a batch POST raises partway through. Node side:
`lib/datasets/kaggleAmazon.test.ts`, 12 new integration cases against the real seeded
database (storage gate on/off, dry-run never persists, real dedup, blank-text skip, safety
ceiling, concurrent-import rejection, resume-offset arithmetic) — unit suite total 51/51,
up from 39. `npm run build` (49 routes, up from 48) and the full Playwright suite (54/54,
no regression) both pass against a freshly restarted dev server.

**What this session did not do, by design**: call `kagglehub.dataset_download` for real at
any point; create, configure, or spend on any real cloud account; run the GitHub Actions
workflow; or download/parse any byte of the real Kaggle dataset. Everything above was
verified with fixtures, mocks, and this project's own dry-run path, consistent with the
brief's own fallback: "If cloud access is missing, finish all repository changes and
provide the exact setup steps. Do not provision paid resources without approval."

Citations checked live, 2026-11-07: Hugging Face's `amazon_us_reviews` dataset card and its
`defunct-datasets/amazon_us_reviews` discussion thread (reports the dataset "defunct and no
longer accessible due to the decision of data providers"); the AWS Open Data registry entry
for `amazon-reviews-pds` (documentation and license file location, content not directly
retrieved); `kagglehub`'s PyPI release pages and docs mirror (confirms `path=`/`output_dir=`
single-file download support and `KAGGLEHUB_CACHE`/`KAGGLE_USERNAME`/`KAGGLE_KEY` env vars).
Web search could not locate `kaggle.com/datasets/cynthiarempel/amazon-us-customer-reviews-
dataset` itself; its license field remains unconfirmed by this project.

## "The live website has too few reviews": diagnosis and the missing publish step

A follow-up brief reported the live website showing too few products and reviews, and
asked this project to trace the full path and fix whatever was actually broken, not just
re-describe the importer. The honest finding, checked directly rather than assumed:

**There is no production deployment.** No `.vercel` link exists, the `vercel` CLI in this
environment is logged out, and README.md/DECISIONS.md already documented this app as "not
deployed yet." The only running instance is the local `next dev` server on this machine,
reading the local `dev.db` SQLite file directly. "The live website" is that dev server.

**The database is not hiding anything.** Queried directly: 28 products (27 published, 1
draft), 163 reviews, 0 rows in `DatasetImportRecord` (confirming no Kaggle or other dataset
import has ever actually run, consistent with every source being storage-blocked). Loaded
`/find` and a product page in a real browser and read the rendered text: every review the
database has for that product rendered on the page, with accurate counts
("11 of 11 reviews rated"). The catalog is genuinely just this small: this project's
fictional sample data was built for a class-project wedge (headphones, 8 products; running
shoes, 6; seven other categories at 2 each), not to look like a populated marketplace.

**One real display bug found and fixed anyway, independent of the data question**:
`app/products/[id]/page.tsx` rendered each "more reviews, by source" group with
`group.reviews.slice(0, 4)` and no way to see the rest, while the heading right next to it
printed the true total in parentheses, e.g. "FROM MARKETPLACES (9)" with only 4 shown and
no control to see review 5 through 9. Invisible today because no current product has more
than 4 reviews in one source-type group, but it is exactly the kind of "hidden by the
application, not missing from the database" bug the brief asked to rule out, and it would
hide real data silently the moment any product crossed that count. Fixed with a real
`components/ReviewGroupList.tsx` ("Load N more" over data already fetched server-side for
matching purposes, so no new query is needed) and verified live: seeded a throwaway
product with 9 reviews in one group in `dev.db`, confirmed the browser showed only 4 with
an honest "Load 4 more (5 left)" control, clicked it, confirmed 8 of 9 rendered with
"Load 1 more (1 left)", then deleted the throwaway rows. `reviewsForProduct` itself
deliberately still fetches a product's full review set in one query (matching/insight
computation needs the complete set to label good-fit/trade-off correctly); the fix is in
what the page *renders* from that set, not in what it fetches.

**`/products/[id]` was already dynamically rendered, not statically cached.** Checked the
build output directly (`ƒ /products/[id]`, both before and after this session's changes):
despite `generateStaticParams`, the route reads `searchParams` (the `?p=` priority query
string), which forces Next.js to render it on demand per request rather than at build time.
So there was no static-cache staleness bug to fix for product pages specifically. A
`revalidatePath`/`revalidateTag` call after publication is still added below, both because
the brief asked for cache invalidation explicitly and as a defensive measure against a
future hosting layer that caches dynamic responses or a future change to this rendering
strategy, not because a staleness bug was found.

**The actual missing piece, confirmed by reading the code, not assumed**: every dataset
source's own code and comments already said this plainly (`kaggleAmazon.ts`: "a later,
separate, explicit promotion step would be needed to turn a matched row into a real
Review... not yet exercised"). Rows reach `DatasetImportRecord` and stop; nothing ever
read that table back out into `Product`/`Review`. Built `lib/datasets/publish.ts`
(`publishEligibleRecords`, `getSourceCoverage`) to close that gap:

- Re-checks the same `SourceRule.storageAllowed && displayAllowed` gate the staging step
  already enforces. Never sets either flag itself; a source that is blocked stays blocked.
- Only auto-publishes a staged row whose product match confidence is at least 0.65
  (stricter than the 0.5 "worth reporting at all" bar `kaggleAmazon.ts` uses for staging);
  everything else is left staged and counted as "needs review" rather than guessed into
  place, consistent with this project's "flag uncertain matches" rule.
- Idempotent by construction: a row already linked to a Review (`publishedReviewId` set, a
  new nullable column added via Prisma migration `20261109025241_dataset_import_publish_
  tracking`) is never reconsidered; a row that would duplicate an existing Review (by
  `(sourceProvider, externalReviewId)`, or by the same contentHash scheme `prisma/seed.ts`
  already uses) is linked to that Review instead of creating a second one. Safe to re-run
  after a partial failure or a re-staged batch.
- Returns `pathsToRevalidate` rather than calling `revalidatePath` itself:
  `revalidatePath` requires an active Next.js request-scoped store and throws
  ("Invariant: static generation store missing") when called from a plain script or a
  Vitest test, which is exactly how this bug first surfaced while writing
  `lib/datasets/publish.test.ts`. The new route, `app/api/admin/import/publish/route.ts`
  (admin-token gated like every other `/api/admin/*` route, same as
  `amazon-kaggle/route.ts`), is the one place with that real request context and is the
  only caller that invokes `revalidatePath` for real.
- Same 5,000-row safety ceiling convention as the rest of this project's dataset tooling,
  checked against the requested batch size up front. An earlier draft of this function
  checked the ceiling against the already-capped query result instead, which could never
  actually trigger; caught while writing the test for it (`refuses a requested limit over
  the safety ceiling`) and fixed before this shipped.

`/admin` now shows, queried directly from the database rather than estimated: a "Review
provenance" breakdown by `sourceProvider`, and a "Dataset publication coverage" section
with staged/published/needs-review counts per dataset source. Today every real-world source
remains blocked (see above), so every number there is expected to read `manual_import` /
zero published / all staged-as-needs-review; the dashboard says so explicitly rather than
leaving that unexplained.

**Alternative product-review source, re-checked live**: the brief asked, if Kaggle stays
blocked, to find an eligible replacement, explicitly ruling out substituting movie-sentiment
or local-business data for product reviews (this project already keeps IMDb, Yelp, and
Google Local structurally out of the Product/Review tables for exactly that reason; see
above). Re-ran the McAuley-Lab/Amazon-Reviews-2023 license check live: the dataset's own
Hugging Face "Dataset License?" discussion thread still has the maintainers stating they
are "not in a position to assign a license" and that the data is available "primarily for
research purposes," same finding as this project's earlier research. A broader search
surfaced third-party "CC0"-tagged Amazon review mirrors on Kaggle/Hugging Face, but a
re-uploader license tag does not grant rights to Amazon's underlying content they do not
own, which is the same reasoning this project already applied to reject the Kaggle mirror
itself and the Yelp/Google Local re-uploads; treating one as authoritative here would be
inconsistent with that standard. **No new eligible product-review source was found.** The
publish engine above is built and tested against this project's own test fixtures (dummy
`SourceRule` providers created and deleted inside `publish.test.ts`, never a real source),
specifically so it is demonstrably correct and ready the moment a human clears a real
source, without requiring or faking one today.

**What this session did not do, by design**: did not flip `storageAllowed` or
`displayAllowed` for `amazon_kaggle` or any other source; did not run a real import against
live external data (none is eligible); did not provision, deploy to, or spend on any real
hosting/database account; did not claim local verification as a live production result.
Testing: `lib/datasets/publish.test.ts`, 13 new cases (gating, confidence threshold,
idempotency, content-hash dedup, safety ceiling, coverage accuracy) — unit suite total
64/64, up from 51. `npm run lint`, `npm run typecheck`, and `npm run build` (50 routes, up
from 49) all pass.

## Kaggle Amazon Sales Dataset import + vibrant redesign (local dev only, 2026-11-11)

A follow-up brief asked to broaden the catalog beyond headphones/running shoes using the
Kaggle "Amazon Sales Dataset" (karkavelrajaj/amazon-sales-dataset) and give the site a more
vibrant, premium visual identity, explicitly scoped to local, non-commercial development,
with instructions to leave the work uncommitted.

**License and provenance, verified live**: fetched the dataset's real Kaggle page.
License is CC BY-NC-SA 4.0 (NonCommercial). 1 file, `amazon.csv`, 4.74 MB, 1465 rows, 16
columns, confirmed by direct inspection via a new local-only helper,
`scripts/kaggle-sales-import/inspect_dataset.py`. Provenance is an uploader re-post of
Amazon's own listing/review data with no confirmed redistribution authority beyond the
self-applied NC tag, the same category of concern this project already used to disable
`amazon_kaggle`/`yelp`/`google_local` for production (see above). The brief's own scope
(local, non-commercial, class-project dev use, never public/commercial deployment) is
exactly what the NC license permits, so this source's `SourceRule`
(`amazon_sales_kaggle`, created by `scripts/import-kaggle-sales.ts` itself, not seeded in
`prisma/seed.ts`) is set to `storageAllowed`/`displayAllowed`/`aiProcessingAllowed = true`
**for local use only**, with a loud console warning and a `retentionNote` stating that
production/public deployment must flip these back to `false` pending real commercial
clearance. This mirrors, not overrides, the conservative default every other real source
in this project uses.

**Architecture reused, not duplicated**: the real `manual_import` ingestion adapter
(`lib/ingestion/`) already does validated, deduped, match-or-create product/review
ingestion; this work extended it (not the separate, cloud-only `amazon_kaggle` module,
which is a different dataset with its own, stricter, already-rejected license finding)
with: a `data/categories/*.json`-backed category check (`isKnownCategory`, replacing a
hardcoded two-value enum) and optional `specs`/`images` fields on `product.create`,
threaded into `Product.specsJson`/`ProductImage`. A real, confirmed gap was fixed as part
of this: `Product` (`lib/types.ts`) had no `images` field at all even though `ProductImage`
existed as both a Prisma model and a type; `lib/matching/index.ts` and
`lib/catalogStats.ts` now include and map it.

**Real category mapping, verified against the actual CSV, not guessed**: the dataset's
`category` column is a pipe-delimited Amazon taxonomy path. Real distinct top-level values
and counts: Electronics 526, Computers&Accessories 453, Home&Kitchen 448, OfficeProducts
31, MusicalInstruments 2, HomeImprovement 2, Toys&Games 1, Car&Motorbike 1,
Health&PersonalCare 1. All nine map cleanly onto existing category configs (mostly
`electronics` and `home_kitchen`); no new category file was needed.

**Review-splitting, verified against real rows, not guessed**: `review_id`/`user_id` are
strict Amazon id formats and reliably comma-split into N segments per product row;
`review_title`/`review_content`/`user_name` are free text and sometimes contain embedded
commas, over-splitting them relative to N. `scripts/import-kaggle-sales.ts` only does a
full per-review split when all five columns agree on segment count; otherwise it imports
the row as a single aggregate review, sourced as "Multiple Amazon customers (aggregated;
individual reviewers not separable in source data)", never guessing a wrong boundary.

**Honesty-preserving fields**: Amazon's own aggregate `rating`/`rating_count` and
`actual_price`/`discounted_price`/`discount_percentage` are stored as explicitly labeled
`specsJson` entries ("not independently verified by RateIt", "historical, not current
pricing"), never copied onto individual reviews or blended with the count of review texts
RateIt actually imports. `brand` has no source column in this dataset; it is stored as the
literal string `"Not stated"` rather than guessed from the product title.

**A real, pre-existing bug found and fixed while verifying in browser**: many of the
dataset's `img_link` URLs (an older WEBP-derivative Amazon CDN path format) return HTTP 400
when fetched directly, which crashed `next/image` outright. Fixed by adding
`components/ProductPhoto.tsx`, a small client component with an `onError` handler that
falls back to the existing generic SVG illustration, used by both `ProductCard.tsx` and
the product page, so a dead image degrades gracefully instead of breaking the page.

**Real import run** (`npm run import:kaggle-sales -- --limit 1465 --publish`): 1465 rows
read, 0 skipped for unmapped category, 2456 review rows built, 1833 individual review
texts imported (623 duplicate on a rerun of an earlier partial run), 1137 products
published. Amazon's own reported rating-count sum across imported products: 26,766,377,
kept explicitly separate from the 1,833 actual review texts RateIt imported, per the
brief's own requirement.

**Visual redesign**: evolved, not replaced, the existing design system. The "jumping
yellow star mascot" with bounce/wave/save-celebration animations and most of the
requested ink-purple/coral/sunshine palette already existed (`components/mascot/*`,
`app/globals.css`); `--color-primary` moved to a more saturated `#8b2fe0` and one new
sparing hero-only accent token (`--color-primary-vivid`) was added, keeping
`--color-primary-dark` (the workhorse body-text/button color) untouched for contrast
safety. `lib/assistant/context.ts` was generalized from two hardcoded category configs to
`getAllCategoryConfigs()` so `/ask` and `/compare`'s assistant grounding covers every
category, not just the original two.

**Stale copy fixed as a direct consequence of real data now existing**: `SampleDataBanner`,
`Footer`, the homepage's "What is actually connected" card, and the `/trust` and
`/how-it-works` pages previously made absolute claims ("all products... are fictional",
"we are not currently connected to Amazon... data", "matching covers headphones and
running shoes so far") that became false once real data was imported (the last one was
already false before this session, since seven more fictional categories existed). All
were corrected to accurately describe mixed real/fictional data without overclaiming.

**What this session did not do, by design**: did not commit any of the above (explicit
instruction); did not enable `aiProcessingAllowed`/`displayAllowed` for `amazon_sales_kaggle`
beyond local dev, and documented that production deployment must close them; did not
attempt to recover or re-host the dead `img_link` URLs; did not add per-category AI
grounding test coverage beyond confirming every category id appears in the prompt context.
Testing: added `lib/ingestion/adapters/manual-import.test.ts` (category validation,
specs/images round-trip) and `lib/assistant/context.test.ts` (all categories present in
grounding context); unit suite 68/68, up from 64. `npm run lint`, `npm run typecheck`, and
`npm run build` (1187 static pages, one per published product plus static routes) all pass.

## Pivot: real, premium, U.S.-only customer-facing shopping site (local dev only, 2026-11-11)

A follow-up brief asked RateIt to look and function like a real, premium, U.S.-only
shopping startup rather than a self-described class-project prototype: hide every
fictional/demo product and review from customer-facing surfaces, show only verified-U.S.,
verified-USD-or-"Price unavailable" products, import three more real Kaggle review
datasets, add a budget filter, a star-rating review filter, a real customer-photo gallery
slot, and tighten the AI assistant's grounding. The founder clarified the scope question
that would otherwise have blocked this: "this startup is a full-functional for a class but
not a real legal startup," which keeps the project non-commercial, so the two
already-established NC-licensed sources' terms and this session's two CC0-tagged-but-
scraped sources all stay in scope under the same local-only, non-commercial discipline
already used for `amazon_sales_kaggle` (see above). None of these four Kaggle sources is
"production-cleared"; every one needs real commercial-use clearance before any public
deployment, exactly as already documented for `amazon_sales_kaggle`.

**Two load-bearing decisions the founder made explicitly, both followed exactly:**
1. **Full hide, not price-blank**, for any product without verified U.S. availability.
   Since `amazon_sales_kaggle` (India/INR) was the large majority of the prior real
   catalog, this intentionally dropped the customer-facing catalog to near-zero until the
   three new U.S. datasets were imported and published later in the same pass.
2. **Commit the prior session's 28 uncommitted files now** as a safety baseline before this
   larger, riskier pivot (schema migration, hiding live data) built on top of it. Done as a
   single local commit (`e0d8399`); never pushed to any remote. Everything in this section
   itself was, per the brief's own instruction, left uncommitted.

**CLAUDE.md rewrite**: dropped the self-deprecating "just a class project, not a live
shopping tool" framing for a direct product-identity statement ("RateIt helps U.S. shoppers
understand which product experiences are relevant to them... Tagline: 'Reviews that matter
to you.'"), moving the UC Berkeley ENGIN 183C origin to a non-leading paragraph that also
explains why it is the reason NC-licensed datasets stay legitimately in scope. Matching
copy fixes across `components/Footer.tsx`, `app/about/page.tsx`, `app/trust/page.tsx`,
`app/feedback/page.tsx`, `app/how-it-works/page.tsx`, `app/page.tsx`, `app/admin/page.tsx`,
and `README.md`, all previously claiming the site was fictional-data-only or "not a live
shopping tool." `components/SampleDataBanner.tsx` was deleted outright: a banner announcing
fictional data makes no sense once fictional data is never shown.

**The single eligibility choke point** (`lib/matching/eligibility.ts`): `customerFacingWhere()`
(a Prisma where-clause factory) and `isCustomerFacingEligible()` (a boolean check), both
gating on `status === "published"`, `dataOrigin !== "fictional_seed"`, and
`availabilityCountry === "US"`. Wired into every customer-facing read path, closing two
confirmed real gaps rather than just the paths that already filtered: `app/api/insights/route.ts`
previously applied no eligibility filter to incoming product ids at all, and
`lib/assistant/context.ts`'s grounding context and valid-id sets previously filtered only on
`status`, meaning a fictional or non-U.S. product could have been recommended or cited by
`/ask` before this change. `lib/matching/index.ts`'s `productsForCategory` gained a
test-only `includeFictionalSeed` escape hatch (used only by `lib/matching/index.test.ts`
against the 27 fixture products, never by a customer-facing path) so the matching engine's
own test suite could keep exercising fixture data without that counting as a production
eligibility bypass.

**Schema** (migration `20261111040855_add_product_origin_and_price_fields`): added
`Product.dataOrigin` ("fictional_seed" | "real_import", explicit, never inferred from
`sourceProvider` since that field is shared by both fictional seed rows and real
operator-entered rows), `availabilityCountry`, `priceCurrency`, `priceAmountCents`,
`priceObservedAt`, and `retailerRatingAverage`/`retailerRatingCount`/`retailerRatingSource`/
`retailerRatingObservedAt` (the retailer's own aggregate rating as recorded in source, kept
structurally separate from `lib/ratings.ts`'s own computed aggregate). Added
`ReviewMedia.attribution`/`sourceUrl`. Backfilled the live `dev.db`: the 27 original fixture
products got `dataOrigin: "fictional_seed"`; `prisma/seed.ts` now sets this explicitly on
insert so a fresh seed is correct without a backfill; `amazon_sales_kaggle` products got
`availabilityCountry: "IN"`, `priceCurrency: "INR"` (its reviews are genuinely India-sourced,
confirmed against the dataset's own real data, not guessed); the pre-existing 169
`manual_import` reviews of unclear origin were left with `availabilityCountry: null`
("not stated," excluded from customer-facing by default) rather than guessed into
eligibility either way.

**Three new real Kaggle review datasets imported**, all routed through the existing
`DatasetImportRecord`/`lib/datasets/publish.ts` staging-then-publish pipeline (not a
direct-write pattern), so all three now show up in `/admin`'s dataset coverage view
automatically, closing a known pre-existing gap where `amazon_sales_kaggle` itself did not
(the admin page's provider id list was hardcoded; it now also lists `amazon_sales_kaggle`,
`grikomsn_cellphones`, `walmart_promptcloud`, and `datafiniti_electronics` directly, since
these local CSV-based retail importers are not part of the separate Hugging-Face-streaming
registry in `lib/datasets/sources.ts`). Each has its own `SourceRule`
(`storageAllowed`/`displayAllowed`/`aiProcessingAllowed = true`, local-only, same
non-commercial caveat as `amazon_sales_kaggle`'s own rule).

- **`grikomsn/amazon-cell-phones-reviews`** (`scripts/import-grikomsn.ts`, provider
  `grikomsn_cellphones`): joins `items.csv` and `reviews.csv` by ASIN; `price`/`originalPrice`
  map directly to `priceAmountCents`/`priceCurrency: "USD"` since the source is already
  plain USD; US signal is `amazon.com` in the item URL. 2,961 reviews published.
- **`promptcloud/walmart-product-reviews-dataset`** (`scripts/import-walmart-promptcloud.ts`,
  provider `walmart_promptcloud`): no stable product-title or price column exists in this
  CSV at all, so every product's `priceAmountCents` stays null ("Price unavailable" renders
  honestly) and its name falls back to a clearly-labeled `Walmart listing {productId}` when
  the review's own `Title` is blank. The five star-count columns map to a product-level
  `retailerRatingCount` (their sum) with no separate `retailerRatingAverage` column
  available. US signal: `walmart.com` in the review page URL, from which the Walmart numeric
  product id is also extracted via regex (the only stable per-product identifier this CSV
  carries). 4,082 reviews published across 1,789 products.
- **`datafiniti/amazon-and-best-buy-electronics`** (`scripts/import-datafiniti.ts`, provider
  `datafiniti_electronics`): each CSV row is already one review (the file is denormalized,
  product fields repeat per review), so no join was needed. Identifier prefers ASIN, falling
  back to EAN. US signal: `amazon.com`/`walmart.com`/`bestbuy.com` in the row's source URLs.
  No retailer-aggregate rating column exists, only per-review ratings. 7,205 of 7,243
  considered reviews published (38 already published on a prior partial run, 0 needing
  review).

**A real architectural gap found and fixed**: `lib/datasets/publish.ts` had no
product-creation capability at all before this pass, only fuzzy jaccard-matching onto
pre-existing products (`matchProductByTitle`, the path the earlier `amazon_sales_kaggle`
import used via `manual_import`, not this staging pipeline). Extended it with an
identifier-based find-or-create path: a row carrying a strong external identifier
(`identifierType`/`identifierValue`, e.g. `asin` or `walmart_product_id`) looks up an
existing product by that identifier first, bypassing fuzzy title matching entirely, and
creates a new product from `payload.create` only when no match exists. This is now a
reusable capability for any future dataset source with a strong external id, not
one-off code.

**Two real bugs found and fixed while importing, not assumed away:**
- **grikomsn: only 29 of ~3,000 reviews initially published.** Root cause: only the first
  review row per ASIN carried `identifierType`/`identifierValue` (nested inside
  `payload.create`), so every subsequent row for the same product had no way to find the
  already-created product and fell through to the uncertain-match queue. Fixed by adding
  top-level `identifierType`/`identifierValue` fields to `publish.ts`'s row payload shape
  (checked as `payload.identifierType ?? payload.create?.identifierType`) and setting them
  on every row in the import script, not just the first per product.
- **Walmart: `Unique constraint failed on the fields: (slug)`.** Root cause: with no real
  product-title column, the importer fell back to the review's own free-text `Title` as the
  product name, which collides across unrelated products sharing a title. Fixed in
  `publish.ts` by checking for an existing product with the candidate slug and appending
  `slugify(identifierValue)` to disambiguate on an actual collision, rather than failing the
  whole batch.

**Final verified counts** (queried directly against `dev.db`, not estimated): 1,868
products are customer-facing eligible (`status: "published"`, `dataOrigin: "real_import"`,
`availabilityCountry: "US"`); 27 fictional-seed and 1,318 India-sourced (`amazon_sales_kaggle`)
products are correctly hidden; 26 products of unclear origin (`availabilityCountry: null`)
are also correctly hidden rather than guessed. Review counts by provider:
`amazon_sales_kaggle` 2,092, `grikomsn_cellphones` 2,961, `walmart_promptcloud` 4,082,
`datafiniti_electronics` 7,205, `manual_import` 169.

**USD-only pricing** (`lib/formatPrice.ts`): `formatPrice()` renders a verified USD amount
or the literal string "Price unavailable," never falling back to the old `priceText`
(unverified, as-recorded-in-source, possibly another currency) as the primary price. Wired
into every price-displaying surface (`ProductCard`, the product page, `CompareView`,
`/ask`, `/saved`); `priceText` is kept only as a secondary "as recorded in source" detail
line on the product page. Added a budget filter to `/find` (genuinely new UI; none existed
before), with four tiers (under $25/$50/$100/$250) plus "no budget limit"; a product with no
verified USD price is excluded from a budget-filtered result set, with a visible count of
how many were hidden for that reason rather than silently dropped.

**Reviews, customer photos, and the AI assistant**: `components/ReviewGroupList.tsx` gained
a client-side 1-5 star filter (chips) over the already-fetched review array, normalizing
each review's rating to its own `ratingScale` before bucketing so mixed-scale sources filter
fairly. `Review` (`lib/types.ts`) and `mapReview` (`lib/matching/index.ts`) now carry
`media: ReviewMediaItem[]` through from `ReviewMedia`, and a new
`components/CustomerPhotoGallery.tsx` renders only real `kind: "customer_photo"` entries,
never a product's own catalog images relabeled as customer photos. **Honestly, this renders
nothing today**: none of the three sources imported in this pass provide per-review photos
(grikomsn and Datafiniti only have product-level images, already used for `ProductImage`;
Walmart has no photo column at all), and no `ReviewMedia` rows exist yet in the database.
The component and the `media` field exist as real, wired infrastructure for whenever a
future source (for example a Reddit import, which already captures a post's own image URL
as `media`) actually populates it, not as a feature faked to look populated now. The
assistant's system prompt (`app/api/assistant/route.ts`) gained explicit rules: every
product it sees already has verified U.S. availability and either a verified USD price or
"Price unavailable," it must never state or guess a price in another currency, and if the
shopper states a budget it must only recommend products at or under that budget in USD
(explicitly allowing "Price unavailable" through, and saying so plainly rather than guessing
a number for it).

**Verification**: `npm run lint`, `npm run typecheck`, `npm test` (68/68, unchanged pass
count since no test needed new fixtures for this pass), and `npm run build` (1,891 static
pages, up from 1,187, matching the large real catalog growth from the three new imports) all
pass clean after every stage described above.

**What this session did not do, by design**: did not commit anything beyond the Stage 0
safety-baseline commit (`e0d8399`), per the brief's own instruction; did not flip any of the
four Kaggle sources' `SourceRule` to production-cleared, and this remains true before any
real commercial deployment; did not attempt to backfill `retailerRatingAverage`/`retailerRatingCount`
for the pre-existing `amazon_sales_kaggle` products from their `specsJson` strings (left null,
consistent with "never guess," revisit only with a real parser if needed later); did not
build server-side pagination for the new star-rating review filter (client-side over the
already-fetched array, matching the existing "Load more" pattern's own scale); did not add a
preview route for hidden/ineligible products (not required by the brief).

## Post-pivot: performance fixes, real matching evidence, category correction, vibrant redesign

After the pivot above landed, `/find` crashed with "Something went wrong finding matches"
and the whole site was slow. Both were real bugs, found and fixed, not flakiness:

**Crash and slowness: N+1 queries that only broke at real-catalog scale.** `rankProducts`
(backing `/api/insights`, called by `/find` and the product page's "better fit" check) ran
`computeInsight`, which is two Prisma queries, once per candidate product. Against the 27
fixture products this was instant; against the real catalog's 1,868-product `electronics`
category it meant roughly 5,600 concurrent SQLite round trips in one request. Two separate
failure modes showed up depending on how the ids were queried: `/api/insights`'s own
eligibility pre-filter and `rankProducts`'s product/review lookups built a single `IN (...)`
clause from the full id list, which SQLite outright rejects past its bound-parameter limit
(Prisma reports this as error **P2029**, "the query parameter limit supported by your
database is exceeded"), that was the user-facing crash. Once ids were chunked small enough
to dodge that, the sheer number of serial round trips was still slow enough in practice to
read as "doesn't work." The same shape of bug independently existed in `app/api/products/route.ts`
(one `getAggregateRating` call per product in a category) and, worse, in
`lib/catalogStats.ts`'s `getTopProducts` (fetched **every** eligible product with no
query-level limit, then ran `getAggregateRating` on all of them just to show 4 homepage
tiles), this alone made the homepage take 30 to 78 seconds to load, confirmed directly in
the dev server's own request log before the fix.

Fixed with two reusable primitives rather than four separate patches:
- `lib/db.ts`'s `inBatches(items, fn, batchSize = 400)`: runs a query once per chunk of an
  array and concatenates results, so any `IN (...)` filter built from an array of unknown
  size stays correct regardless of how large the real catalog grows. Used in
  `app/api/insights/route.ts` and `rankProducts`.
- `lib/matching/index.ts`'s `rankProducts` and `lib/matching/ratingsBulk.ts`'s new
  `aggregateRatingsBySlug` both now bulk-fetch every candidate product and its reviews in
  two queries total, then compute insights/ratings in memory, instead of one round trip per
  product. `computeInsight`'s own per-product logic was split into a pure
  `computeInsightCore(product, reviews, priorities, customKeyword)` function with no
  database access, so both the single-product path (`computeInsight`, still used by the
  product page and `compareRecommendation.ts`) and the bulk path share the exact same
  scoring logic instead of two implementations that could drift apart.
- Verified live, not just by reasoning about it: `/api/insights` for the full 1,868-product
  electronics category went from a crash (P2029) to 1.85 seconds; the homepage from 30-78
  seconds to about 1 second; `/api/products?category=electronics` from 6-14+ seconds to
  under 3 seconds.

**A second, deeper gap found while verifying the crash fix: the real catalog had zero
matching evidence.** Even once `/find` stopped crashing, every one of the 1,868 real
products returned "not enough reviews" for every priority, because none of the three new
importers (or the prior session's `amazon_sales_kaggle` import) had ever populated
`ReviewAttributeMention` rows, only the 27 fictional fixture reviews had them (hand-authored
in `data/reviews.json`). Each category config's `synonyms` list per priority (e.g.
`electronics.json`'s battery priority lists "battery, charge, charging, runtime, all day")
existed for exactly this purpose but had never been read by any code path. Founder asked to
build it now rather than defer it.

- New `lib/matching/attributeExtraction.ts`: keyword-matches a review's real text against
  its product's own category vocabulary. This project has no sentiment model, so polarity
  is never independently assessed per attribute; it is read directly from the review's own
  real star rating (normalized rating >= 0.8 -> positive, <= 0.4 -> negative, else mixed),
  so a mention honestly means "this review mentions X and the reviewer rated the product
  high/low/middling overall," not an independently-assessed claim about sentiment toward X.
  `note` is a real substring of the review's own text around the matched word (never
  invented), so every mention still traces back to source text. A review with no rating
  produces no mentions, since polarity cannot be derived without one.
- Wired into `lib/datasets/publish.ts` so every future publish run populates mentions
  automatically, and a new one-time backfill, `scripts/backfill-attribute-mentions.ts`,
  for the ~16,000 reviews published before this fix existed. Idempotent (skips a review
  that already has a mention). Run against all four real sources: 5,334 of 16,340 reviews
  matched at least one attribute keyword, 7,004 mention rows created. The other 11,006 had
  no real evidence for this project's narrow priority vocabulary (mostly short, generic
  reviews), which is an honest result of simple keyword matching, not a bug to paper over.
  Verified live: the same 1,868-product electronics query that returned 1,868
  "not_enough_reviews" before the backfill returned a real mix (46 good-fit, 48 trade-off,
  20 mixed, 1,754 still not-enough-reviews, which tracks since most Walmart products only
  have one or two reviews each) after it.

**A real category bug, found while investigating why only one category had data.** All
three new import scripts hardcoded `category: "electronics"` for every product. That is
correct for `grikomsn` (a cell-phones dataset) and `datafiniti` (an Amazon/Best Buy
electronics dataset) but wrong for Walmart's 1,789 products, which are general merchandise,
not confirmed to be "electronics." The Walmart CSV has no category or department column at
all, only a review's own free-text `Title`.

- New `lib/matching/productCategoryClassifier.ts`: a conservative title-keyword classifier
  against all 9 category configs' own product-type vocabulary (distinct from the priority
  synonym lists above). Only ever reclassifies away from the existing default when a title
  clearly matches another category's keywords; never guesses when nothing matches.
- New `scripts/backfill-walmart-categories.ts` reclassified existing products and
  regenerated their `ReviewAttributeMention` rows under the new category's own vocabulary
  (an `electronics`-vocabulary mention like `attribute: "display"` means nothing once a
  product moves to, say, `home_kitchen`, which has no such priority, so leaving stale
  mentions in place would have silently orphaned that evidence). Wired into
  `scripts/import-walmart-promptcloud.ts` for future runs.
- **Honest result, checked directly rather than assumed**: only 30 of 1,789 Walmart
  products actually moved category (28 to headphones, 2 to clothing_accessories). The
  deeper reason "only one category has data" is not fully a classifier bug: 1,615 of 1,789
  Walmart products (90%) have **no real title at all** in the source CSV (the review's own
  `Title` field was blank, so the importer's placeholder `Walmart listing {id}` name is all
  that exists), and there is no text to classify from for those. Of the 174 products with
  a real title, 144 are genuinely electronics and 28 genuinely headphones. Defaulting an
  unclassifiable product to "electronics" (the existing default, not a new guess) is the
  honest choice here, not a bug left unfixed.

**Visual redesign, by explicit founder request ("catchy cool vibrant gen-z styles and
themes"), replacing the prior soft-shadow minimalist look.** Moved the design system to a
bolder, higher-contrast neobrutalist-pop treatment: 2px near-black (`--color-ink: #14101f`)
borders and hard, flat offset shadows (`--shadow-pop`: `4px 4px 0 0 var(--color-ink)`,
never a soft blur) on cards, buttons, chips and badges, replacing the old thin border plus
soft drop-shadow. New `.btn-pop` utility class gives every primary action a "press in" hover
state (shadow shrinks and the element shifts toward it). Two new sticker-style accent
colors, `--color-lime` (`#c3f53c`) and `--color-hotpink` (`#ff5ea8`), used only as bright
badge backgrounds with the same near-black text on top, never as text color on a light
background (the raw hues do not pass WCAG AA as text; `--color-ink` on either one measures
roughly 14.6:1 and 6.6:1 respectively, both well past the 4.5:1 AA floor, confirmed by
direct contrast-ratio calculation, not assumed). Headline font swapped from Fraunces (a
serif) to Space Grotesk (a chunky geometric sans, loaded the same way via `next/font/google`)
for a more techy, less "classic premium" feel; the existing `.font-serif-heading` CSS class
name was kept as-is to avoid touching the 22 files that already reference it, just repointed
to the new font via the `--font-serif` CSS variable, so it is now an accurate style but an
inaccurate name. `components/Nav.tsx`, `components/Footer.tsx`, `components/FitBadge.tsx`,
`components/SaveButton.tsx`, `components/RealDataChip.tsx`, `components/PriorityChips.tsx`,
`app/page.tsx` and `app/find/page.tsx`'s buttons/chips were updated to the new treatment;
this covers every page's shared chrome plus the two highest-traffic pages (home, find) but
was not independently re-applied to every remaining page's one-off button or chip markup
line by line.

**Verification**: fixed the `includeFictionalSeed` test escape hatch
(`lib/matching/index.ts`'s `productsForCategory`) as a direct consequence of the category
fix above: it previously meant "skip all eligibility filtering" rather than "scope to
`dataOrigin: fictional_seed`," so once real headphone products existed (from the Walmart
reclassification), `lib/matching/index.test.ts`'s fixture-only traceability test started
pulling in real products too and timed out. Scoped the escape hatch to
`dataOrigin: "fictional_seed"` explicitly, matching what its name already promised. Ran a
real `@axe-core/playwright` sweep (not the stale `e2e/accessibility.spec.ts`, which still
targets pre-pivot fixture product slugs now hidden by the eligibility gate and needs its own
follow-up update) against every live, real page at 375px and 1280px after the redesign:
zero serious or critical violations at either width. `npm run lint`, `npm run typecheck`,
`npm test` (68/68), and `npm run build` (1,891 static pages) all pass clean.

**What this pass did not do, by design**: did not update `e2e/accessibility.spec.ts`,
`e2e/screenshot.spec.ts`, or `e2e/core-flow.spec.ts`, which all still reference pre-pivot
fictional fixture product slugs (`nimbus-anc`, `cloudrest-endurance`, `pulsebook-air-14`)
that the Stage 4 eligibility gate correctly hides now, so those three specs will fail for a
reason unrelated to this pass's changes; flagging this as a real, pre-existing maintenance
gap rather than silently working around it. Did not re-run the Datafiniti/grikomsn products
through the new title classifier (both are already correctly categorized by their own
dataset's real content). Did not extend the redesign to every remaining page's individual
button markup beyond Nav/Footer/FitBadge/SaveButton/RealDataChip/PriorityChips/home/find.
Did not commit any of this session's work, consistent with the pivot's own standing
instruction.

## Real marketplace pass: category navigation, featured products, comparison picker, photos

A follow-up brief, now describing RateIt as "a real U.S. shopping startup," asked to fix
category navigation, replace the "Highest rated" homepage section, rebuild the comparison
picker into a searchable one, give the site a premium Gen Z look built around real product
photography, and audit customer-facing surfaces and AI retrieval for leftover fictional
data. All of it was built and verified against the live, real catalog, not assumed.

**1. Category navigation now reflects real catalog state.** Confirmed directly: only 3 of
the 9 configured categories have any eligible products at all (`electronics` 1,838,
`headphones` 28, `clothing_accessories` 2); the other 6 have zero. Every category-listing
surface (`Nav`, the homepage tiles, `/find`'s picker, `/compare`'s picker) previously read
from the full static 9-category config list regardless of real product counts, which is
exactly the "Running Shoes and Home & Kitchen show up with nothing in them" bug reported.
New `getPopulatedCategories()` (`lib/catalogStats.ts`) returns only categories with at least
one real, reviewed, eligible product, and a new `/api/categories` route serves it to client
components. `Nav`, `/find`, and `/compare` all now fetch and render only this list; the old
"No products yet. Request one or import real data." per-category fallback copy was deleted
entirely (the category simply never appears) rather than shown and then apologized for.
Homepage search suggestions (`HeroSearch`) are now generated from this same populated list
plus each category's own priority vocabulary (`Best {category} for {priority}`), with a
10-product-minimum floor per category before it earns a suggestion, replacing the previous
hardcoded prompts that named running shoes and a blender neither of which the catalog has
ever had any products for.

**Real category mis-assignment found and fixed, not just hidden.** The brief's own example
("a tablet bundle or DVD player that includes headphones should appear under its primary
product type") pointed at a real bug in last session's Walmart title classifier
(`lib/matching/productCategoryClassifier.ts`): a title mentioning both a primary device and
a bundled accessory (for example "Ematic 7\" Portable DVD Player with Matching Headphones
and Bag", or a fitness tracker described as a "Sports Watch Bracelet") was classified by
whichever keyword happened to match first, landing 4 DVD players/tablets in `headphones`
and 1 fitness tracker in `clothing_accessories`. Fixed with a small `DEVICE_ANCHOR_KEYWORDS`
list (tablet, DVD player, TV, security sign, activity tracker, etc.) checked before the
normal category keyword list, forcing `electronics` for a clear bundle regardless of what
accessory word also appears. Re-ran `scripts/backfill-walmart-categories.ts` (already
built last session): 6 products corrected. One new false positive this introduced along the
way ("Stereo Gaming Headset ... for Laptop Mac Nintendo Switch Games" briefly misclassified
as electronics because "laptop" was in the anchor list as a compatibility mention, not a
bundle) was caught by re-inspecting the full headphones list after the fix, not assumed
correct; removed "laptop" from the anchor list and re-ran the backfill to restore it.
Verified the final headphones and clothing_accessories lists by reading every one of their
real product names directly: all 23 headphones and 1 clothing item left are genuine.

**2. "Most reviewed" replaces "Highest rated."** The old section ranked by this app's own
rating average with no minimum sample size, which surfaced products like a CCTV warning
sign rated 5/5 from exactly one review. New `getMostReviewed(limit, minReviews)`
(`lib/catalogStats.ts`) ranks by real, distinct, eligible review count instead (tie-broken
by rating), with a **minimum of 5 reviews**, chosen directly from this catalog's real
review-count histogram: of 1,868 eligible products, 898 have exactly 1 review and 392 have
2; only about 189 products clear a 5-review bar, which is enough for a credible 4-card
featured section without resorting to single-review products. If fewer than the requested
card count clears the bar, fewer cards render rather than backfilling with thin-evidence
products (verified: the section never pads itself). Cards now show RateIt's own review
count and the retailer's own separately-labeled total side by side (for example "4.6 / 5
(495 of 503 RateIt reviews)" next to "Amazon total: 929 ratings") rather than blending the
two, and show the verified USD price via `formatPrice`.

**Short display names, derived from real fields, never invented.** New
`lib/productDisplayName.ts`'s `shortProductName()` extracts a card-sized name from a long
real title (for example "Motorola Moto G7 Play 32GB AT&T Prepaid Smartphone" trims to
"Motorola Moto G7 Play 32GB · AT&T Prepaid"-style output) by taking the title's own leading
phrase up to a natural boundary, then appending storage size, carrier, or condition
modifiers the title already states, deduplicated against what the leading phrase already
shows. Two real bugs were caught and fixed while testing it against actual catalog titles:
the boundary regex initially split on any bare hyphen, truncating mid-word on hyphenated
model numbers and compound words ("915-000224" into "915", "On-Ear" into "On"); fixed by
requiring the hyphen boundary to have surrounding whitespace. Wired into every
customer-facing card (`ProductCard`, the homepage's Most Reviewed section, `/ask`'s
recommendation cards, `/saved`, the comparison picker and table) with the full real title
kept as a tooltip and as the only name shown on the product detail page itself, per the
brief's explicit instruction to retain the full source title there.

**3. Comparison picker rebuilt from a "wall of pills" to a searchable, shared-selection
picker.** The old `/compare` rendered every single product in a category as a pill button
with its full long name, 1,838 of them for `electronics`; genuinely unusable, and also the
likely cause of a real performance finding below. Replaced with a text search box over the
current category's products (client-side substring match, capped to 8 results shown at a
time), each result showing a real thumbnail (`ProductPhoto`), the short display name, brand,
verified price, and real review count, with an Add/Remove button. A second real
architecture bug was found while rebuilding this: `CompareView` kept its own local
`selectedIds` state, completely disconnected from `lib/compareSelection.ts`'s shared,
cross-page `useCompareSelection()` hook that `/find`'s `ProductCard` and `CompareTray`
already used, so a selection made while browsing `/find` and a selection made on `/compare`
itself could silently diverge. `CompareView` now uses the same shared hook throughout, and a
new `CompareToggleButton` adds an "Add to compare" control to the product detail page too,
so a shopper can build a comparison from search results, a product page, or the picker
itself, exactly as asked. `useCompareSelection`'s own max was quietly 4 while the compare
page itself only ever displayed 3; reconciled to 3 everywhere, matching the brief's "preserve
the current limit of three." `app/compare/page.tsx`'s server-side id validation also had a
real eligibility gap (`status: "published"` only, missing the `dataOrigin`/`availabilityCountry`
checks every other customer-facing path uses), closed with the same `customerFacingWhere()`/
`isCustomerFacingEligible()` gate as everywhere else; removed its arbitrary "first two
products alphabetically" auto-selected default in favor of genuinely starting empty (or
reflecting whatever the shopper already has selected from browsing) per "show the
comparison as soon as two products are selected," not before. A selected-products tray with
individual remove controls sits above the search box; a `sm:hidden` "swipe sideways" hint
was added above the comparison table itself after checking the rendered mobile layout and
confirming the table (already horizontally scrollable) gave no visual cue that there was
more to see.

**4. Visual refresh: the jumping star removed, a real-photo collage added, copy trimmed.**
`HeroMascot` (the homepage's jumping star) and its now-unused component file were deleted
outright, per explicit instruction, while the assistant's small wave animation and the save
toast (different mascot moments, not named in this brief) were left as is. A new
`getProductsWithPhotos()` query feeds a 6-tile real-photo collage into the hero section,
each tile a real, clickable product; it draws only from products that actually have a
`kind: "official"` image, never padding with placeholder illustrations. The long "What is
actually connected right now" paragraph about databases, imports and Reddit credentials was
cut to a short "Why trust these reviews" blurb with the real review/product counts and a
link to the existing Trust page, per "keep a concise explanation... and link to the existing
Trust page for details" rather than re-explaining it on the homepage itself.

**A real, severe image-rendering bug found and fixed while testing the collage.** A handful
of real rows in these datasets (7 of 79 real `ProductImage` rows: a Fry's URL, an eBay URL,
one Best Buy URL) use plain `http://` instead of `https://` for an otherwise-already-allowed
host. `next/image` treats a protocol mismatch as a hard, page-crashing render error, not a
catchable image-load failure the way a 404 is, so any list page that happened to render one
of these products (confirmed live: it crashed the full `/find` results page the first time
it rendered an eBay product) would break entirely for every shopper, not just show a broken
thumbnail. Fixed two ways: a new shared `lib/imageHosts.ts` is now the single source of
truth for exactly which (protocol, hostname) pairs are allowed, consumed by both
`next.config.ts` (so the real http URLs that exist can actually render) and a new check
inside `ProductPhoto` itself that falls back to the placeholder illustration for any URL
that is not on the list, checked before next/image ever sees it, so a future row with yet
another host degrades gracefully instead of crashing its page. Also discovered and fixed:
41 of the catalog's 79 real images (`i5.walmartimages.com`, `pisces.bbystatic.com`,
`static.bhphoto.com`, `images.frys.com`, `i.ebayimg.com`) were silently falling back to
placeholders because their hosts were never in `next.config.ts`'s `remotePatterns` at all
(only the two Amazon CDN hosts were listed); adding them more than doubled real,
render-working photo coverage (38 to 79 of 1,868 eligible products, about 4.2%).

**Honest limit on new photo sourcing, reported plainly rather than attempted around the
rules.** The brief asked to "look for suitable U.S. sources with product identifiers and
clear image display rights" for products with no photo. Checked existing source metadata
first (the fix above); for products with genuinely no image URL in any imported dataset
(95.8% of the eligible catalog, overwhelmingly the Walmart source, which carries no image
column at all), there is no credentialed, rights-clear path available in this environment to
source a replacement: CLAUDE.md's "no scraping of live marketplaces, ever" rule and the
absence of any image-provider API credentials make this a hard stop, not a judgment call.
These products continue to show the existing labeled placeholder illustration, never a
fabricated or scraped photo.

**5. Performance bugs found while testing the rebuilt pages, fixed, not worked around.**
Two real N+1-style bugs were found live, not in theory: (a) `app/api/products/route.ts` and
`lib/catalogStats.ts`'s old `getTopProducts` each ran `getAggregateRating` (two queries) once
per product in a category before rendering anything; for the real `electronics` category
(1,838 products) this made the homepage take 30 to 78 seconds to load and `/api/products`
take 6 to 14+ seconds, confirmed directly in the dev server's own request log. Fixed with a
new `lib/matching/ratingsBulk.ts`'s `aggregateRatingsBySlug()`, bulk-fetching every
candidate product's reviews in two queries total regardless of catalog size; homepage load
time dropped to about 1 second. (b) `/find`'s results page rendered every single matching
product at once with no pagination (1,838 `ProductCard`s for `electronics`), confirmed to
be slow enough that a full-page screenshot of it timed out at 30 seconds during testing.
Fixed with real pagination (20 per page, a "Load N more (M left)" control matching the
existing pattern already used by `ReviewGroupList`), resetting to page one whenever sort,
filter, or budget changes so a shopper is never silently shown a stale page of a different
result set.

**A severe, newly-relevant AI scaling bug found during the data-quality audit.** The
brief's own instruction to audit "AI retrieval" surfaced a real problem:
`lib/assistant/context.ts`'s `buildGroundingContext()` (the system prompt behind `/ask`)
fetched and embedded **every** eligible review verbatim, which was fine against the
catalog's earlier size but now means over 16,000 real review texts in one prompt, far
beyond any model's practical context budget; this would have made `/ask` fail outright on
its very first real request against today's catalog, not just run slowly. Fixed with a
bounded, round-robin sample (`sampleReviewsForGrounding`): at most 3 reviews per product
(preferring ones that already have attribute-mention evidence), capped at 1,500 reviews
total, selected breadth-first across products rather than truncated in id order (which
would have silently favored whichever products happen to sort first and never shown a
second or third review for anyone). The prompt now says plainly when it is working from a
sample rather than the full review set.

**Data-quality audit of customer-facing surfaces and AI retrieval, as asked.** Grepped
every `prisma.product.*` read path in the app for one missing the shared eligibility gate;
found exactly one (the `/compare` gap described above) and fixed it. Checked
`ProductAiSummary` (the AI product-summary cache) directly: zero rows exist, since
`ANTHROPIC_API_KEY` is not configured in this environment and the feature has therefore
never actually run here, so there was nothing stale to invalidate, reported as such rather
than claimed as done. Found and fixed two further AI prompts
(`lib/assistant/productSummary.ts`, `lib/assistant/compareRecommendation.ts`) that still
said "You are RateIt's ... assistant for a class-project MVP" and "these reviews are
development/seed data unless told otherwise, never imply they are verified real customer
reviews": stale instructions left over from before the eligibility gate guaranteed every
review either prompt ever sees is real, eligible, and imported, directly contradicting the
rest of the site's honest "these are real reviews" framing. Updated both to state plainly
that the reviews they receive are already real and eligible.

**Verification**: `npm run lint`, `npm run typecheck`, `npm test` (68/68; two tests
intermittently hit SQLite lock contention from the dev server running concurrently during
this pass, confirmed by re-running with the dev server stopped, not a real regression), and
`npm run build` (1,892 static pages) all pass clean. Tested live end to end with Playwright
(the Chrome extension tool in this environment cannot reach `localhost`, confirmed earlier
this session; Playwright drives a separate, local browser and was used for all live
verification): homepage, `/find` with a real priority search through to 20-at-a-time paginated
results, a real product page (`Logitech 915-000224 Harmony Ultimate One`), and a complete
comparison (searched "phone," added two real products, saw the side-by-side table render
with "Not enough reviews yet" correctly labeling thin evidence) at both 1280px and 375px
widths. A real `@axe-core/playwright` sweep at both widths across every live page: zero
serious or critical violations.

**What this pass did not do, by design**: did not attempt to source new product photos from
any external API or by scraping, for the reasons stated above; did not update the three
stale Playwright specs (`e2e/accessibility.spec.ts`, `screenshot.spec.ts`,
`core-flow.spec.ts`) that still reference pre-pivot fictional fixture slugs, a pre-existing
gap noted in the prior section and still unresolved; did not add server-side search or
pagination to the comparison picker's result list (client-side substring filtering over an
already-fetched category, consistent with `/find`'s existing client-side filtering scale);
did not commit any of this session's work, consistent with the standing instruction to
leave changes uncommitted.

## Production database: switched from SQLite to a real Postgres, fixing the Vercel build

The founder asked to merge to `main` so the site could be seen on Vercel. Two real,
sequential build failures surfaced once that happened, fixed in order rather than guessed
at in advance:

**Build failure 1: the generated Prisma client did not exist on a fresh checkout.**
`lib/generated/prisma` is correctly gitignored (it is generated code), but `package.json`'s
`build` script was just `next build`, never `prisma generate`, so Vercel's fresh install had
nothing to import from `@/lib/generated/prisma/client`. Fixed with a `postinstall` script
(`prisma generate --config prisma7.config.ts`), the standard Prisma-on-Vercel pattern.

**Build failure 2: no real production database existed for SQLite to even pretend to be.**
`generateStaticParams` in `app/products/[id]/page.tsx` queries the database at build time to
pick which product pages to prerender; on Vercel this failed with "Cannot open database
because the directory does not exist," since `dev.db` (SQLite) is gitignored and never
deploys, and SQLite is documented elsewhere in this file as not viable on serverless
infrastructure regardless. A Prisma Postgres database, provisioned through the Vercel
Marketplace, was already connected to the `rate-it` Vercel project's Preview and Production
environments (confirmed via `vercel env ls`: `DATABASE_URL`, `DATABASE_URL_POOLED`,
`PRISMA_DATABASE_URL`, `POSTGRES_URL`, created by someone else roughly 10 hours before this
fix), just never wired into the application.

**What changed**: `prisma/schema.prisma`'s datasource switched from `sqlite` to
`postgresql`. `lib/db.ts` and `prisma/seed.ts` switched from `@prisma/adapter-better-sqlite3`
to `@prisma/adapter-pg` (`PrismaPg`), following Prisma's own documented Node.js/TCP pattern
for Prisma Postgres (an HTTP/WebSocket serverless-driver path also exists for edge runtimes,
`@prisma/adapter-ppg`, but this app runs on standard Node.js functions, not edge, so the
plain TCP adapter is correct). The now-unused `@prisma/adapter-better-sqlite3` and
`better-sqlite3` packages were removed. `package.json`'s `build` script now runs
`prisma migrate deploy --config prisma7.config.ts` before `next build`, so every future
deploy applies any new migration automatically using Vercel's own injected `DATABASE_URL`,
without this project ever needing a human (or this agent) to run migrations against
production by hand.

**Migration history was reset, not carried forward, because this is a real provider
switch.** Prisma's migration SQL is dialect-specific (SQLite's `AUTOINCREMENT`/types are not
Postgres's), so the 9 existing SQLite-dialect migration folders cannot apply to a Postgres
database at all. Deleted them and generated one fresh baseline entirely offline, with no
database connection needed: `prisma migrate diff --from-empty --to-schema prisma/schema.prisma
--script --config prisma7.config.ts`, which diffs "nothing" against the current schema and
renders the Postgres `CREATE TABLE` statements directly, saved as a new
`20261111050000_init_postgres` migration. `migration_lock.toml` updated to `postgresql` to
match. This is the same approach an earlier, abandoned `fix/vercel-postgres` branch had
independently arrived at (confirmed by inspecting it, not copied blindly): that branch was
based on a commit from before almost all of this project's real feature work and would have
deleted the eligibility gate, every dataset importer, and everything else built since, so it
was not merged; only its general approach (provider switch, adapter swap, collapsed
migration history) was reused, applied fresh on top of the current, real codebase.

**A real operating boundary respected, not worked around**: this environment's own safety
policy blocked two direct attempts to pull the production `DATABASE_URL` into this local
session (`vercel env pull` targeting `.env` directly, and again targeting the `production`
environment), both flagged as credential materialization. Rather than find a way around
that block, the fix was restructured so it never needs this agent to see or hold the
production connection string at all: `prisma migrate deploy` runs inside Vercel's own build,
using Vercel's own natively-injected environment, the same way any other Vercel deployment's
migration step would. Local development is a separate, still-open question, noted below.

**What this left open, reported plainly rather than silently assumed away**: with the
datasource now Postgres-only, local development can no longer run against the local
`dev.db` SQLite file at all (Prisma ties one datasource provider to the whole schema, not
per-environment), so `npm test` (several suites are real integration tests against a live
database) and `npm run build` could not be verified locally after this change, only
`npm run lint` and `npm run typecheck` (neither needs a database connection) were confirmed
clean. Getting local development working again needs either the founder running
`vercel env pull .env.local --environment=production --yes` themselves (not blocked for a
human running it directly, only for this agent), or adding the same `DATABASE_URL` to the
Vercel project's Development environment via the dashboard so a non-production-flagged pull
succeeds. Separately, and already flagged to the founder directly: this real Postgres
database starts empty. None of this session's real imported review/product data (it lives
only in the local, gitignored `dev.db`) has been moved there yet; the Vercel deployment will
build successfully and show a genuinely empty, but structurally correct, catalog until that
data is copied over or the import scripts are re-run against the real `DATABASE_URL`.

## One-time data transfer: local SQLite into the real Postgres database

The production site built successfully but showed no products, since the real catalog only
ever existed in the local, gitignored `dev.db`. Rather than re-running every import script
against production (slow, and some of those scripts talk to external APIs), wrote a single
one-time script, `scripts/migrate-sqlite-data-to-postgres.ts`, that reads `dev.db` directly
with Node's built-in `node:sqlite` (`DatabaseSync`) and writes through the app's own,
Postgres-configured Prisma client. Node's built-in reader was necessary because the app's
Prisma client is now Postgres-only end to end (see above) and cannot open a SQLite file at
all; `node:sqlite` sidesteps that entirely by never going through Prisma for the read side.

Copies `SourceRule`, `Product`, `ProductIdentifier`, `ProductImage`, `Review`,
`ReviewAttributeMention`, `ReviewMedia` in that dependency order, batched 500 rows at a time
via `createMany({ skipDuplicates: true })`. Deliberately does **not** copy
`DatasetImportRecord`, `DatasetImportCheckpoint`, `IngestionRun`, or `IngestionIssue`: these
are staging/audit tables for the import pipeline itself, not customer-facing data, and
re-running an import later would regenerate them naturally. Two SQLite storage quirks had to
be discovered empirically, not assumed, before the script's field mapping was correct:
`DateTime` columns are stored as ISO 8601 strings with a `+00:00` offset, and `Boolean` is
stored as `0`/`1` integers, not native booleans.

Ran once, successfully, verified by comparing to the pre-transfer local counts: `SourceRule`
13, `Product` 3257, `ProductIdentifier` 3229, `ProductImage` 1440, `Review` 16527,
`ReviewAttributeMention` 7248, `ReviewMedia` 0. The script is kept in the repo (not deleted
after the run) as a record of exactly how the transfer worked, in case it is ever needed
again; it is not part of any build or deploy step and does nothing unless invoked by hand.

## AI assistant: switched from the paid Anthropic API to Groq's free tier

The founder asked whether `/ask` and the product-page AI summary could run on a free model
instead of a paid Anthropic API key, since this remains a non-commercial class project with
no funding behind it. Migrated all three structured-output call sites (`app/api/assistant
/route.ts`, `lib/assistant/productSummary.ts`, `lib/assistant/compareRecommendation.ts`)
from the direct `@anthropic-ai/sdk` (`client.messages.parse` with `zodOutputFormat`) to the
Vercel AI SDK (`ai`, `generateText` with `output: Output.object({ schema })`) paired with
`@ai-sdk/groq`, calling Groq's API directly with the founder's own `GROQ_API_KEY`, not routed
through Vercel's AI Gateway billing (the founder explicitly wants genuine free-tier usage,
not a gateway-metered path). Model chosen: `openai/gpt-oss-120b` (OpenAI's open-weight model,
served by Groq), picked over the originally-planned `llama-3.3-70b-versatile` after that model
turned out to no longer exist on Groq's live API at all (a 404 `model_not_found`, caught only
by actually calling `/ask` end to end, not by the installed package's bundled docs, which
listed the now-retired model as supported). Confirmed `gpt-oss-120b` supports `json_schema`
structured output with a direct test call to Groq's `/chat/completions` endpoint before
wiring it into the app. Groq's free-tier model lineup is documented to change over time
(`console.groq.com/docs/models` has the current list); this is a known, stated risk, not
assumed to be stable going forward.

`GROQ_API_KEY` replaces `ANTHROPIC_API_KEY` everywhere: the health check
(`app/api/health/route.ts`), the "not configured" UI copy in `app/ask/page.tsx` and
`components/CompareView.tsx`, `.env.example`, `CLAUDE.md`, and `README.md`. The same
degrade-gracefully behavior is unchanged: without a key, `/ask` and the AI summary return a
clear "not configured" message, and every rule-based surface (`/find`, `/products/[id]`,
`/compare`) is completely unaffected either way. `@anthropic-ai/sdk` was removed from
dependencies once confirmed (via grep) that nothing else imported it.

**A second, unrelated build failure surfaced immediately after this migration**, initially
mistaken for a transient issue (retried once, failed identically): `npm run build` reported
`P1001 Can't reach database server at base` during `generateStaticParams`, even though
`npm test` had just passed moments earlier against the same real database. The actual cause
had nothing to do with Groq: an earlier `vercel env pull .env.local --yes` run (pulling this
project's Development-environment variables for an unrelated purpose, see above) had written
the literal placeholder text `"[SENSITIVE]"` for `DATABASE_URL`, `DATABASE_URL_POOLED`,
`POSTGRES_URL`, and `PRISMA_DATABASE_URL` into `.env.local`, which is the Vercel CLI's own
redaction behavior for env vars marked "Sensitive" on the dashboard (it cannot decrypt them
to plaintext for a CLI pull). Next.js loads `.env.local` with higher precedence than `.env`,
so this placeholder silently overrode the real, working connection string that `.env` already
had, only during `next build`'s own env-loading path. Fixed by deleting those four placeholder
lines from `.env.local`, letting the real value in `.env` take effect again; `.env.local` now
only carries `ADMIN_ACCESS_TOKEN` and Vercel CLI metadata, nothing database-related. Full
verification suite (lint, typecheck, test, build) passed clean afterward.

The founder has since obtained a Groq API key and added `GROQ_API_KEY` to both local
`.env.local` and Vercel's project environment variables. The health check reported
`ai_assistant: "ok"` immediately, but a real end-to-end `/api/assistant` call surfaced three
more real problems, each only discoverable by actually calling Groq's live API rather than
by reasoning from docs or the schema alone, fixed in order:

1. **`gpt-oss-120b`'s strict JSON schema mode rejects an optional Zod field outright.**
   `AssistantResponseSchema`'s `comparisonNote` was `z.string().optional()`; Groq's strict
   mode requires every property in `properties` to also appear in `required` (optionality
   has to be expressed as nullable, not omitted). Changed `.optional()` to `.nullable()`;
   downstream code already treats `null` the same as absent.

2. **`buildGroundingContext()` was already a real, pre-existing scaling bug, just never
   triggered until now.** It unconditionally serialized the entire eligible catalog (1,868
   products, a fixed 1,500-review sample) into every `/ask` prompt. Measured directly:
   roughly 280,000 tokens, more than double `gpt-oss-120b`'s 131k context window, and the
   kind of size that would have strained a smaller-context model regardless of provider.
   The real fix was retrieval, not a smaller cap: `selectGroundingProducts()` now matches
   the shopper's query against product name, brand, category and summary (keyword overlap,
   case-insensitive), falling back to a representative sample spread across every category
   when the match is too thin (fewer than 5 hits) or there is no query text to match, so the
   assistant still has something real to ground on. `MAX_GROUNDING_PRODUCTS` and
   `MAX_GROUNDING_REVIEWS` still exist as hard ceilings on top of that, not as the only
   control. The same unbounded pattern existed in `lib/assistant/productSummary.ts`, which
   sent every review for one product with no cap at all; one real product in this catalog
   has 1,596 reviews. Fixed the same way, scoped to one product: capped to 20 reviews,
   preferring ones with attribute-mention evidence.

3. **Groq's actual free-tier constraint is a rate limit, not the model's context window,
   and it is tighter than the window by over an order of magnitude.** Confirmed empirically
   (not from docs) by reading response headers across every chat-capable model on this
   account: every one of them, `gpt-oss-120b` included, is limited to 8,000 tokens per
   minute total, prompt and completion combined, regardless of the model's advertised
   context length. No model swap fixes this; the actual request has to fit. Recalibrated
   `MAX_GROUNDING_PRODUCTS` to 25 and `MAX_GROUNDING_REVIEWS` to 18 (down from the
   context-window-sized 150 and 400 chosen in step 2, before this limit was known), and cut
   `maxOutputTokens` from 2048 to 500 across all three call sites, since the actual schema
   output (a short summary, up to 3 short verdicts, a one-sentence comparison) never needed
   anywhere near 2048 tokens. Also set `providerOptions: { groq: { reasoningEffort: "low" } }`
   on all three calls: `gpt-oss-120b` is a reasoning model that spends output-token budget on
   hidden reasoning before the actual answer, which at the default effort level consumed the
   entire 500-token budget and produced an empty, schema-invalid response; `"low"` leaves
   enough budget for real output.

Verified end to end afterward with a real query against the live dev server: a genuine,
schema-valid, Groq-generated response citing real stored Walmart reviews by id, with working
source URLs, and `/api/health` reporting `ai_assistant: "ok"`. Lint, typecheck, the full test
suite, and the production build all pass. Two unrelated, pre-existing data-quality issues
surfaced in that live response, worth noting but out of scope here, not touched: some
imported Walmart products have `brand: "Not stated"` with no price captured, and at least one
imported review's text has visible mojibake (`IÃ¢â¬â¢ve` instead of `I've`), consistent with a
Latin-1/UTF-8 decoding mismatch somewhere in that import path.

**Pushed to production, then two more real failures surfaced there that local testing had
not hit, both caught by reading live Vercel function logs (`vercel logs`), not by guessing:**

1. **A genuine schema bug, not a prompt problem.** `AssistantResponseSchema.recommendations`
   was `z.array(...).min(1)`. When the shopper's question genuinely has no good match in the
   grounding context, the honest answer is zero recommendations with `notEnoughData: true`,
   exactly what the model tried to return, and Groq's own schema validation then rejected it:
   `jsonschema: '/recommendations' does not validate with /properties/recommendations/
   minItems: minItems: got 0, want 1`. The schema was forcing a lie. Removed `.min(1)`;
   `notEnoughData` already carries the "nothing fit" signal, so an empty array is a valid,
   honest response, not a missing one. Reverified against the exact query that produced
   this in production ("12 hour battery... glasses"): now returns a clean
   `recommendations: []`, `notEnoughData: true` response instead of a 502.

2. **Groq's 8,000-tokens-per-minute limit is shared across this whole app's account, not
   per endpoint.** Production logs showed a `/api/assistant` request rejected at "Requested
   10939" immediately after several `/products/[id]` page loads, each of which calls
   `generateProductSummary()` (a separate, real Groq call) on any product view whose AI
   summary isn't cached yet, which is every product on this freshly-transferred production
   database. Ordinary browsing can exhaust the shared quota moments before an unrelated
   `/ask` request, even when that request alone would fit comfortably. Decided not to build
   retry/backoff for this: Groq's own `retry-after` was 36 to 59 seconds in the observed
   failures, far too long to usefully retry within a user-facing request, and a queuing
   system is disproportionate engineering for a non-commercial class project's free-tier
   usage. Instead, `/api/assistant` now distinguishes this case from a real failure: a Groq
   429 or 413 (rate limit or request-too-large) now returns a specific, honest "The assistant
   is temporarily busy. Please try again in a moment." (HTTP 429) instead of the generic
   "could not complete that request," so a shopper (or the founder, testing it) can tell a
   transient free-tier limit apart from an actual bug. This is a known, accepted limitation
   of running the free tier under concurrent load, not something considered fully solved.

**Verified the fix against the live site (via `vercel curl`, since direct deployment URLs
are protected by Vercel Authentication), and it still failed, two more times, each a real
bug, each only visible under production's real traffic pattern:**

3. **The output token budget was too tight for the model's actual answer length, and it
   was not a one-time fluke.** After fixing the two issues above, a real query against
   production failed with "max completion tokens reached before generating a valid
   document": the model had written 2 of 3 recommendations, then ran out of its 500-token
   budget before writing `comparisonNote` and `notEnoughData`, producing a truncated,
   schema-invalid JSON fragment. A shorter-answer query had passed locally with the same
   500-token budget moments earlier, which is exactly the risk: an LLM's answer length is
   not fixed, so a budget that happens to fit one response is not a guarantee for the next.
   Raised `maxOutputTokens` to 900 for `/api/assistant` and 700 for the other two call
   sites (their schemas are smaller), with real token-budget headroom re-verified below.

4. **The row-count caps on the grounding context (`MAX_GROUNDING_PRODUCTS`,
   `MAX_GROUNDING_REVIEWS`) were never a real guarantee, only a reasonable-looking guess.**
   Production logs showed the exact same "Request too large" failure recurring on different
   queries ("Requested 11010", "11030", "11123") even after they had been recalibrated and
   verified once. The actual catalog's line lengths vary enough by category and by review
   (some categories' `summary` text runs much longer than others; some review texts are far
   longer than the sampled average) that a fixed row count is not a reliable proxy for real
   tokenizer cost. Added a second, independent backstop in `buildGroundingContext()`:
   `takeWithinCharBudget()` caps the final serialized PRODUCTS and REVIEWS sections to a
   hard character length (7,000 and 9,000 respectively) after the row caps already apply,
   truncating by whole lines, never mid-line, so the total is bounded no matter which
   specific rows got selected. Measured the real worst case afterward across five
   representative queries (the two that had failed in production, a clean match, a
   no-match fallback, and the full-catalog-sample no-query path): 16,375 characters,
   about 4,094 tokens, the largest of the five, comfortably inside the available budget
   once the static system prompt (about 450 tokens), the JSON schema definition, the query
   itself, and the 900-token output reservation are all accounted for against the 8,000
   token/minute ceiling.

Re-verified all three of the exact queries that had failed in production, now locally
against the same grounding logic: all three return clean, complete, schema-valid responses.
Lint, typecheck, the full test suite, and the production build all still pass. Separately
noticed, not yet acted on: the Vercel AI SDK's own automatic retry logic retried a
rate-limited request up to 3 times during this testing, which is sensible for a transient
429 but pushed one request's total latency to 56 seconds; if this proves disruptive in
practice, the fix would be capping or disabling that retry behavior for this endpoint
specifically, trading a slower eventual success for a fast, honest "try again" response.

5. **The same "schema forces a lie" bug existed one level deeper, per recommendation, not
   just at the top level.** `AssistantResponseSchema`'s per-recommendation
   `supportingReviewIds` was also `z.array(z.string()).min(1)`. A real production query (a
   prepaid-phone question) failed with `/recommendations/2/supportingReviewIds ... got 0,
   want 1`: the model wanted to mention a third product but had zero review ids it was
   confident enough to cite for it, which is exactly the honest answer. The route already
   drops any recommendation left with zero *valid* supporting review ids after parsing
   (`safeRecommendations`'s final filter), so letting the model return an empty array here
   is safe, not a missing safeguard; the `.min(1)` was only ever forcing an invalid
   response instead of letting that existing filter do its job. Removed it here, and
   proactively in `lib/assistant/productSummary.ts`'s `supportingReviewIds` too (same
   shape, same risk: a `notEnoughData: true` summary can honestly cite zero reviews, and
   nothing downstream required a non-empty array there either).

**While rewriting `/ask`'s default example prompts to reflect what the catalog can actually
answer (a separate, founder-requested change), confirmed directly against the live database
that the two "built-in" default prompts in product history's example set, now replaced,
describe a category this catalog does not have at all.** Measured: 1,843 `electronics`
products with 14,194 reviews (almost entirely older prepaid/feature cell phones, from the
`grikomsn` Amazon cell-phone dataset), 24 `headphones` products with 51 reviews, 1
`clothing_accessories` product with 3 reviews, and zero running-shoe products of any kind.
The old examples ("a marathon training shoe...", "hot summer trail runs...") would reliably
return "not enough data" on first click, which is honest but a poor first impression for a
feature meant to demonstrate value immediately. Rewrote `EXAMPLES` in `app/ask/page.tsx` to:
two prompts verified (by direct repeated calls, not assumed) to reliably return a real,
confident, schema-valid answer ("a comfortable pair of headphones for long flights,"
"a reliable prepaid phone for an older parent"), then one prompt kept from a category with
zero real products ("a marathon training shoe for someone with wide feet"), deliberately
placed last so a shopper's first click demonstrates the honest "not enough data" behavior
as an intentional feature of this app, not a broken one. Noted directly: the underlying
LLM call is not fully deterministic, so even a well-supported query can occasionally return
"not enough data" on a given run (observed roughly 1 in 4 on the headphones prompt before
simplifying its phrasing from a compound, multi-clause ask to a plainer one, after which it
returned a confident answer on every repeated test); this is accepted as inherent to a real
LLM call, not something to engineer around further for a set of three example prompts.

Also fixed, found while in this area: `app/ask/page.tsx` and `components/CompareView.tsx`
still told shoppers the assistant "uses Claude (Anthropic)," and
`components/AiProductSummary.tsx`'s product-page summary byline still said "Generated...by
Claude," both stale leftovers from before the Groq migration that this session's earlier
work had missed. Fixed to describe the real backend (an AI model via Groq) without naming
a specific model in UI copy, consistent with this project's rule against hype words and
over-specific claims in customer-facing text.

## Catalog overhaul: Amazon Reviews 2023 + Sephora, review quality, a lightweight ranker,
## marketplace/comparison UI, and a 3-line LLM contract (in progress)

The founder asked for a much larger initiative: real catalog growth from two new sources
(Amazon Reviews 2023, Kaggle's Sephora skincare dataset), review matching that rewards
quality over raw count, a small trained ranker evaluated against the existing weighted
baseline, marketplace subcategories/filters, a genuinely mobile comparison view, and a
much shorter, stricter LLM answer format. Staged per the working agreement; each stage is
verified (lint/typecheck/test/build) before the next starts. Full plan recorded in this
session's plan file; this section tracks the real decisions and findings as they happen.

**Decided, not re-litigated**: the brief's "every displayed product needs a verified price
and image, including existing listings" applies only to products created by the two new
imports. The existing catalog keeps today's "Price unavailable"/placeholder-illustration
behavior; `CLAUDE.md` rule 4 and `lib/matching/eligibility.ts`'s `customerFacingWhere()` are
unchanged. Confirmed directly with the founder before planning, given the scale of impact
(most of today's catalog has neither a verified price nor a verified image).

**Dataset licensing, verified for real before building anything**:
- Amazon Reviews 2023 (McAuley-Lab, mcauleylab.ucsd.edu) has no formal data license
  anywhere: the official site has none, the GitHub repo's MIT license covers code/scripts
  only (confirmed by reading the actual LICENSE file text), and the Hugging Face dataset
  card has no license field. This dataset already has a disabled entry in
  `lib/datasets/sources.ts` for an unrelated reason (no Parquet/datasets-server support);
  the license gap is separate and applies to the direct-download route too. Treated under
  this project's own established precedent for exactly this situation (`grikomsn_cellphones`,
  `walmart_promptcloud`, `datafiniti_electronics`): local, non-commercial dev use only, a
  loud `console.warn`, and a `SourceRule.retentionNote` stating production needs real
  clearance first.
- Kaggle's `nadyinky/sephora-products-and-skincare-reviews` is genuinely CC BY 4.0
  (confirmed via the page's own `schema.org` JSON-LD: `"license":{"name":"Attribution 4.0
  International (CC BY 4.0)"...}`), a real, clean, commercially usable license with one
  requirement: attribution. Cleaner footing than every other dataset source this project
  has used; its `SourceRule.retentionNote` documents the license and the attribution
  requirement instead of the local-only caveat, and a visible attribution line is added
  where the dataset is actually used.

**Real data checked before coding (Stage 0), not assumed**:
- Amazon Reviews 2023 review rows really do carry `verified_purchase` (boolean) and
  `helpful_vote` (int) fields, confirmed by fetching and gunzipping real rows live. Meta
  rows carry `images` (100% populated across 1,200 sampled rows spanning four categories)
  but `price` is frequently null: sampled 300 meta rows each for `All_Beauty` (19.3% have a
  price), `Electronics` (45.7%), `Video_Games` (53.0%), `Amazon_Fashion` (13.7%). `categories`
  (the subcategory source) is populated for `Electronics`/`Video_Games` (90-96%) but empty
  for `All_Beauty`/`Amazon_Fashion` in the same sample. Electronics and Video_Games are
  therefore the strongest categories for the strict price+image gate and happen to be the
  most Gen-Z-relevant (earbuds, gaming accessories) too.
- Sephora's real `product_info.csv` header has **no image URL column at all**. Its review
  CSVs have no verified-purchase-equivalent field, but do have real helpful-vote-style
  signals (`is_recommended`, `helpfulness`, `total_pos_feedback_count`/
  `total_neg_feedback_count`). `price_usd` is well populated (~91% in a 500-row sample).
  `primary_category`/`secondary_category`/`tertiary_category` are real and usable for
  subcategory mapping. Consequence, reported honestly rather than worked around: Sephora
  products cannot pass the strict "verified image" gate this round with this file alone;
  Sephora's practical contribution this round is staged review text and ratings, not new
  product cards with photos. No scraping or invented image was substituted for this gap,
  per rule 8.

**A real, pre-existing bug found and fixed while doing this inspection**:
`scripts/kaggleResolve.ts`'s `resolveKaggleDatasetDir()` took the *entire* trimmed stdout of
`resolve_dataset.py` as the resolved path. On a dataset that's already cached, `kagglehub`
prints nothing extra, so this happened to work; on a genuinely fresh download (this
project's first time resolving the Sephora dataset), `kagglehub` itself prints progress
lines ("Downloading to X.archive...", "Extracting files...") to stdout before the real
path, and the old code returned that whole multi-line blob as a filesystem path. Every
future first-time Kaggle dataset resolution would have hit this. Fixed to take the last
non-empty line, correct in both the cached and fresh-download case; verified by actually
resolving the Sephora dataset fresh (first-ever download in this environment) afterward.

**Stage 1 (schema) complete**: added `Product.subcategory` (nullable String) and
`Review.verifiedPurchase`/`helpfulVotes`/`qualityScore` (nullable Boolean/Int/Float) via a
real migration against the live dev Postgres database (`20261113041857_add_subcategory_
and_review_quality_fields`), no backfill needed since every existing row gets `null`, the
designed-neutral default for every downstream read. Threaded through `lib/types.ts`
(`Product.subcategory`, `Review`'s three new fields, `CategoryConfig.subcategories?`/new
`SubcategoryDefinition`) and `lib/matching/index.ts`'s `mapProduct`/`mapReview`. Note:
`lib/datasets/publish.ts`'s `DatasetRowPayload` already declared an unused `helpfulVotes?:
number` field before this change; nothing ever read it. This stage's `Review.helpfulVotes`
column finishes that wiring in Stage 4, it isn't a brand-new concept. Lint, typecheck, the
full test suite (68/68, unchanged), and the build all pass.

**Stages 2-3 (review-quality scoring, wired into matching) complete**: new
`lib/matching/reviewQuality.ts`, a documented heuristic (not a trained model, that's Stage
6's ranker): concreteness (word-count band plus a digit/unit specificity bonus), relevance
(count of already-extracted `ReviewAttributeMention`s for that review, reusing
`extractAttributeMentions`, not duplicating it), a generic-praise/same-run-near-duplicate
penalty, and `verifiedPurchase`/`helpfulVotes` as secondary bonuses applied last and
bounded, never able to dominate the primary factors, per the brief. Bounded to
`[0.25, 2.0]`, 1.0 neutral. Wired into `lib/datasets/publish.ts`'s review-create path,
gated to `amazon_reviews_2023`/`sephora_skincare` only via a new `QUALITY_SCORED_SOURCES`
set; attribute-mention extraction was reordered to run before `Review.create` (it needs no
review id) so its count can feed the quality score, then attribute mentions are created
against the real review id afterward, same as before. Added `verifiedPurchase` to
`DatasetRowPayload` (the `helpfulVotes` field already existed there but nothing had ever
read it).

`lib/matching/index.ts`'s `reviewWeight()` now multiplies its existing weight by
`review.qualityScore ?? 1`. Every review from every other source has `qualityScore === null`
forever, so this multiplier is exactly `1` for all of them, confirmed by the full existing
test suite passing unchanged (75/75: the 68 pre-existing plus 7 new `reviewQuality.test.ts`
cases) with no edits to any existing test's expectations. `MIN_REVIEWS_FOR_CONFIDENCE`'s
raw-count check (`totalEvidenceCount`, which counts review ids pushed into per-polarity
arrays, not the weighted sum) is untouched: count still gates confidence, quality only
changes how much a given piece of evidence contributes to `score`, matching "review count
is context for confidence only." `lib/ratings.ts`'s `computeAggregateRating` stays a plain
mean this round, a deliberate scope decision, not an oversight. Lint, typecheck, test, and
build all pass.

**Stage 4 (Amazon Reviews 2023 importer) complete, verified against live data, not just
unit tests**: new `lib/datasets/amazonReviews2023.ts` (`streamGzipJsonl`, a genuine
early-stopping Node-builtins-only gzip/JSONL reader; `streamAmazonCategory`, a bounded
meta-prefix `parent_asin` join; `mapAmazonRowToRetailRow`, pure mapping plus the strict
gate check); `lib/datasets/strictPublishGate.ts` (`evaluateStrictCreateEligibility`, the
one shared helper enforcing the founder's "new imports only" strict price+image rule,
called by this importer before ever building a `RetailRow.create` block; `publish.ts`
itself stays permissive, unchanged, for every other source); `scripts/import-amazon-
reviews-2023.ts` (`npm run import:amazon2023 -- --category <name> [--limit N]
[--meta-prefix-limit N] [--dry-run|--publish]`), `SourceRule` set for `amazon_reviews_2023`
under the established local-non-commercial precedent (see above). Added `priceText`/
`priceObservedAt` to `RetailCreateSchema` and `verifiedPurchase`/`helpfulVotes` to
`RetailRowSchema` in `lib/datasets/stageRetailRows.ts`, and made `publish.ts`'s
`product.create` consume all four (backward compatible: every existing caller that omits
them is unaffected). A real bug was found and fixed while writing this: the strict gate's
inputs (price, images) come from the shared meta row, identical for every review on the
same `parent_asin`, so it must be re-checked on every row for a listing, not just the
first, or rows 2..N of a gate-failed listing would be staged with no product to ever
attach to; fixed before it shipped, covered by a dedicated test.

A fixed, documented snapshot date (`2023-09-01`) is used for `priceObservedAt` on every
product this importer creates, not the import's own wall-clock time, since this is
historical dataset content and "observed now" would overstate its freshness; `priceText`
is set to "Listed price as of 2023 (Amazon Reviews 2023 dataset snapshot)" for the same
reason.

Verified for real, not just via unit tests with mocked fetches: a live dry run against
`Electronics` with a 3,000-row meta prefix (`metaRowsScanned: 3000, reviewRowsScanned:
5000`) found 21 candidate joined rows, 13 passing the strict gate (8 failed on price, 0 on
image, matching Stage 0's measured coverage exactly); raising the meta prefix to 50,000
reached the full requested target of 50 candidates with 40 (80%) passing. A real,
non-dry-run `--publish` run of 40 Electronics rows was then inspected directly in the
database: real products with correct `status: "published"`, `availabilityCountry: "US"`,
`priceCurrency: "USD"`, multiple real `m.media-amazon.com` image URLs per product, correct
`asin` identifiers, and reviews carrying real, varying `qualityScore` values (observed
0.275 to 1.36 in this run) plus real `verifiedPurchase`/`helpfulVotes` values, exactly as
designed; these products already satisfy the existing, unchanged `customerFacingWhere()`
gate and are live on `/find` immediately. Lint, typecheck, the full test suite (95/95, 12
new cases across `amazonReviews2023.test.ts` and `strictPublishGate.test.ts`), and the
build all pass.

**Two more real bugs found and fixed while actually running this importer at a larger
scale**, both only visible under real conditions, not unit tests with mocked fetches:

1. A genuine mid-stream network failure (`UND_ERR_SOCKET`, a dropped connection partway
   through a 60,000-row meta-prefix read for `Video_Games`) crashed the whole process
   instead of failing gracefully. Added retry-with-resume to `streamGzipJsonl`: on failure
   it re-fetches from the start and skips the rows already yielded in a prior attempt
   (this dataset's server offers no byte-range resume), mirroring the retry pattern already
   established in `lib/datasets/huggingface.ts`'s `getWithRetry`.
2. That retry alone did not fully fix it: the real crash was an *unhandled `'error'` event*
   on the raw fetch-body stream (a socket close emits `'error'` directly on that stream, and
   `.pipe()` does not forward it to the destination on its own), which Node's default
   behavior turns into a process-crashing throw, bypassing the `try/catch` around the
   `readline` iteration entirely before the retry logic in (1) ever got a chance to run.
   Fixed by explicitly forwarding the source stream's `'error'` into `gunzip.destroy(err)`,
   so it surfaces through the one path already being caught. Reproduced the exact real
   failure mode in a test (a `ReadableStream` whose source calls `controller.error()` after
   the fetch has already resolved, distinct from a rejected fetch promise) to confirm the
   fix actually works, not just that the code compiles.

Ran the importer for real across all five Gen-Z-themed categories named in the brief
(`Electronics`, `Video_Games`, `All_Beauty`, `Amazon_Fashion`, `Home_and_Kitchen`), 50-60
rows each, `--publish`ed: real earbuds/controller/skincare/fashion/dorm products with real
USD prices, real multi-photo coverage, and real reviews now live on `/find`.

**Stage 5 (Sephora importer) complete, verified against live data**: new
`scripts/import-sephora.ts` (`npm run import:sephora -- [--limit N] [--dry-run|--publish]`),
reading the local CSV via the existing `resolveKaggleDatasetDir`. A real bug was found
immediately on first run: `allReviews.push(...parsedRows)` overflowed the call stack,
because these review files are named by product-index range, not review count (there are
genuinely ~1.1 million review rows across the 5 files, confirmed: `reviewsRead: 1094411`),
far more than `push(...)`'s spread can handle at once. Fixed with `Array.concat()`. Added
`subcategory` to `RetailCreateSchema`/`publish.ts`'s `product.create` (Sephora's real
`primary/secondary/tertiary_category` columns are a genuine taxonomy source; the Amazon
importer was updated to use its own `categories` breadcrumb the same way).

`SourceRule` for `sephora_skincare` is written differently from every other source in this
project on purpose: CC BY 4.0 is genuinely clean, so its `retentionNote` documents the real
license and the attribution requirement, not a local-only caveat. Attribution added to
`app/trust/page.tsx`'s new "Dataset attribution" section, crediting nadyinky's dataset and
linking the CC BY 4.0 license text, since `DECISIONS.md` alone does not satisfy a license's
public-attribution requirement.

Verified for real: a dry run of 300 review rows staged all 300 (`no_positive_price: 0,
no_real_image: 300`), confirming Stage 0's finding exactly: Sephora's price coverage is
real and good, but its product file has no image column at all, so every row fails the
strict gate by design. A real `--publish` run of 100 rows confirmed the honest fallback
works end to end: `staged: 100, published: 0, needsReview: 100`, visible in `/admin`'s
existing coverage view rather than silently dropped or worked around with a scraped or
invented image, per rule 8. Lint, typecheck, the full test suite (98/98), and the build all
pass.

**Stage 6 (lightweight trained ranker) complete, with an honest methodological limitation
flagged rather than hidden.** `scripts/build-eval-pairs.ts` generates
`data/eval/shopper-scenario-pairs.json` from real catalog products (real review counts,
real average ratings, real attribute-mention counts), not invented data. Given how thin
review evidence genuinely is at this catalog's current size (most imported products carry
1-2 reviews), the brief's "manually label a small set of shopper scenarios" is implemented
as a stated, principled rule over real numbers (prefer the higher-rated product for a given
priority, falling back to more attribute-specific evidence, falling back to "tie") rather
than independently deliberated per-pair human judgment, which this project's scope does not
support and which, honestly, would mostly restate the same real numbers anyway. The rule is
documented in the script itself, not left implicit. 42 pairs were generated this round
(0 ties, after switching from sorted-adjacent to top-vs-bottom-converging pairing, which
produced 16 ties out of 26 pairs on the first attempt, too thin a spread to be a meaningful
discriminative signal).

`lib/ranking/features.ts`'s `extractFeatures()` reuses the real app's own
`computeInsight`/`getAggregateRating`/`reviewsForProduct` (via a new
`scripts/dump-ranker-features.ts`, run with `tsx --conditions=react-server` to select
`server-only`'s harmless `"react-server"` export condition instead of its real-client-bundle
guard, a legitimate use of that package's own escape hatch for a script that only ever runs
server-side, not a workaround of what the guard is actually for), producing a 5-feature
vector: the existing rule-based `priorityMatchScore`, mean `qualityScore` across the
product's reviews, a price-fit score against the scenario's stated budget, this app's own
computed rating average, and a log-scaled review-count confidence term.
`scripts/ranker-train/` (a one-off Python venv, `scikit-learn`/`numpy` only, same pattern as
`scripts/kaggle-sales-import/`) fits a pairwise logistic regression on a held-out split
grouped by real product id (the same listing never appears in both train and test, fixed
seed 42, documented for reproducibility), comparing it against the baseline (the existing
`priorityMatchScore` alone).

**Result, reported honestly rather than oversold**: held-out pairwise accuracy was 50% for
the baseline and 100% for the learned ranker, clearing the planned 5-point activation
margin. But this specific result should not be read as proof the ranker generalizes: the
hand-labeling rule's primary signal is average rating, and the ranker's own features
include that exact rating average directly, while the baseline (`priorityMatchScore` alone)
does not have as direct a relationship to it. Inspecting the actual learned coefficients in
`lib/ranking/rankerWeights.json` confirms this plainly: `ratingAverage`'s coefficient (1.34)
dominates `priorityMatchScore`'s (0.15), and `meanQualityScore`/`priceFitScore` both landed
at exactly 0.0. The model mostly learned to reproduce the same rule used to generate its own
labels, a real methodological circularity, not a validated improvement to real-world
ranking quality. A genuinely meaningful test would need preference labels from an
independent source (a real shopper study, not a rule over the same data the ranker reads),
which is out of scope for this prototype.

Because of this, `lib/ranking/rankerGate.ts` requires **two** independent conditions before
any live code path would ever use the learned ranker, exactly as the plan specified: the
recorded eval result must say `active: true` (it does, this round), **and** an operator
must explicitly set `RANKER_ACTIVE=true` (unset by default, nowhere in this codebase sets
it). Meeting the numeric activation margin does not by itself flip any live ranking
behavior; `rankProducts()`/`computeInsightCore()` remain completely untouched at runtime
either way. `RANKER_ACTIVE` is deliberately left unset, given the circularity above: this
is recorded as a real, working, tested mechanism for a possible future round with
genuinely independent labels, not something the founder should turn on based on this
round's numbers. Lint, typecheck, the full test suite (114/114, 16 new cases across
`features.test.ts` and `rankerGate.test.ts`), and the build all pass.

**Stage 7 (marketplace UI: subcategories, price labels, mobile comparison) complete.**

Subcategory filtering is genuinely data-driven, not cosmetic: `lib/matching/index.ts`'s
`productsForCategory()` takes an optional `subcategoryKey`, resolved against the active
category's own config (`data/categories/*.json`'s new `subcategories` array) into a list of
real raw taxonomy values via Prisma's `subcategory: { in: [...] }`; an unknown key matches
nothing rather than silently falling back to the unfiltered list (confirmed by a new test).
`app/api/products/route.ts` takes a `subcategory` query param; `app/find/page.tsx` renders
a `<select>` only when the active category declares subcategories.

Real coverage was checked before building any of this, not assumed: of the five newly
imported categories, only `gaming_toys_hobbies` (43/44 products, concentrated into a few
real buckets: Games, Headsets, Controllers, Accessories, Consoles) and `home_kitchen`
(43/44, but spread across 35 distinct raw values, almost all appearing exactly once) ended
up with real subcategory data from the Amazon metadata's `categories` breadcrumb;
`All_Beauty`/`Amazon_Fashion` had none (0%, matching Stage 0's measurement). Of the two with
real data, only `gaming_toys_hobbies` got a `subcategories` config added this round:
`home_kitchen`'s 35-way fragmentation across 44 products would make a filter there
cosmetic, not useful, and that is recorded here as a deliberate scope decision, not an
oversight. A fresh, real, incremental Amazon importer run also surfaced that the first
Electronics import (done earlier in Stage 4, before this subcategory work existed) never
got the field populated; a second small batch was run afterward specifically to confirm the
real end-to-end mechanism works for the field it was designed around, not just the
first-written category.

Price display: `lib/formatPrice.ts` gained `isListedPrice()`/`priceDisplayLabel()`,
checking whether `priceText` starts with "Listed price" (the exact string `lib/datasets/
amazonReviews2023.ts` writes for its 2023 snapshot prices). Wired into
`components/ProductCard.tsx` and the three price-rendering spots in
`components/CompareView.tsx`, rendering a plain-text "(listed price)" qualifier next to the
dollar amount, with the full source-date detail in a `title` attribute, never color-only.
`formatPrice()` itself and its literal "Price unavailable" state are unchanged.

Mobile comparison: `components/CompareView.tsx` now renders two layouts from the same
`insights` data, not one adapted into the other: a stacked card per product (`sm:hidden`),
and the existing horizontally-scrolling table (now `hidden sm:block`, since a 480px-wide
table only actually needs horizontal scroll once there is enough width for more than one
column to show at a time). Both reuse new, shared `rowCellFor()`/`bestProductIdsForRow()`
helpers that surface the already-computed-but-previously-unused `AttributeFit.summary` text
as a real pros/cons line per cell, and mark whichever product has the strongest real
evidence for a given priority row with a plain-text "Best here"/"Best" label (never color
alone; `FitBadge` already pairs an icon with text, this is a second, independent textual
signal), using a documented rank (`good_fit` > `mixed` > `trade_off` > `not_enough_reviews`)
and showing no marker at all when every compared product ties.

**A real operational issue found and fixed, not a code bug**: the long-running local dev
server (started hours earlier in this session, before Stage 1's schema migration existed)
had a stale, in-memory Prisma Client and threw `Unknown argument 'subcategory'` on every
request once the subcategory filter code shipped. Next's dev server does not reload the
Prisma Client when it is regenerated on disk while already running. Restarting it (the
only fix; no code change) resolved it immediately, confirmed by then re-running the exact
failing request successfully. Noted here since it is exactly the kind of thing that looks
like a real bug until traced to its actual, non-code cause.

Verified live against the real imported gaming data (not just unit tests): `/api/products?
category=gaming_toys_hobbies&subcategory=headsets` returns exactly the 7 real headset
products; an unknown subcategory key returns zero, not the unfiltered 44. `/compare` and
`/find` both load without a server error for the gaming category. The client-rendered
comparison table/mobile-card markup itself (the "Best here" marker, the stacked layout)
could not be visually verified in this environment, which has no way to run a real,
JS-executing browser against `localhost`; this is stated plainly rather than claimed as
confirmed. Lint, typecheck, the full test suite (123/123, including a new real integration
test against the live `gaming_toys_hobbies` data), and the build all pass.

**Stage 8 (the 3-line LLM contract) complete, verified against the live Groq API.**
`app/api/assistant/route.ts`'s `AssistantResponseSchema` is now capped at three lines:
`bestMatch`, `mostImportantTradeoff`, and an optional `alternative`, each `{ productId,
line, supportingReviewIds } | null`, plus `evidenceLimited: boolean`. The system prompt
requires reviewer-attributed phrasing for subjective claims ("Reviewers say...") and an
explicit rule that `alternative` stays null unless it offers a real, meaningful benefit,
never filled in just to reach three lines. `lib/assistant/compareRecommendation.ts` and
`app/api/assistant/compare/route.ts` got the identical schema shape, one consistent AI
contract across `/ask` and `/compare`. `app/ask/page.tsx` and `components/CompareView.tsx`
were rewritten to render the compact 3-line form (a shared `AnswerLine` component on
`/ask`) instead of the old full-paragraph-per-recommendation cards, linking to the real
product page rather than duplicating full review cards inline.

**A real, pre-existing bug was found and fixed while verifying `/compare`'s AI
recommendation live, not introduced by this stage's schema change.**
`generateCompareRecommendation` selected the reviews shown to the model via
`insight.matchReasons`, which requires a review to have *both* a `reviewerContextTags`
match against the priority's `contextBoost` list *and* a real attribute mention. No real
imported review from any source has ever had `reviewerContextTags` populated (every
importer leaves it `"[]"`, confirmed by reading `lib/datasets/publish.ts`'s `Review.create`
calls directly), so `matchReasons` has been empty for all real data regardless of
priorities, since whichever import first built this feature. This silently meant
`/compare`'s AI recommendation could never ground on real reviews at all: confirmed by a
live call against two real electronics products with 1,596 and 614 real reviews each,
specifically for `battery`/`price` priorities with hundreds of real matching attribute
mentions on file, which still returned `bestMatch: null` before the fix. In scope to fix
here, not a separate detour: it directly blocked the exact feature this stage was building.
Fixed by selecting relevant reviews directly from real `attributeMentions` (the same
signal `lib/assistant/context.ts`'s `/ask` grounding already correctly uses), bypassing the
always-empty `matchReasons` indirection entirely.

Fixing that then surfaced the same output-token-budget issue found earlier for `/ask`:
`maxOutputTokens: 500` was too tight once the model had substantially more real evidence
to discuss, confirmed by a live 502 with the Groq error naming the exact truncation
("missing properties: 'alternative', 'evidenceLimited'"). Raised to 900, matching `/ask`'s
already-proven value, since the schema is now identical.

**Verified against the live Groq API, not just unit tests**: a real `/ask` query returned
a genuine, complete, schema-valid 3-line answer with reviewer-attributed phrasing and real,
working review source URLs. A real `/compare` call against two real, heavily-reviewed
electronics products returned a genuine grounded recommendation (real product, real cited
reviews, correct `alternative: null` since no second product offered a distinct benefit,
correct `evidenceLimited: false`). Repeated calls with the same inputs also surfaced real,
inherent LLM non-determinism: the same `/compare` request returned a confident result on 1
of 4 tries and an honest `evidenceLimited: true` on the others, despite abundant real
evidence being available every time. This is accepted as inherent to a real LLM call,
consistent with the same conclusion already reached for `/ask`'s example-prompt variance
earlier in this project, not chased further with additional prompt tuning. Lint, typecheck,
the full test suite (123/123, unchanged), and the build all pass.

## Stage 9: final report for the catalog overhaul (Amazon Reviews 2023 + Sephora, review
## quality, lightweight ranker, marketplace UI, 3-line LLM contract)

All nine stages complete, each independently verified (lint, typecheck, test, build, plus
real live calls against the dev database and the live Groq API where applicable) and
committed locally on `main` (9 commits, not yet pushed to `origin/main`; nothing in this
brief asked for changes to stay uncommitted, unlike an earlier session's pivot work, so
this is a decision point for the founder, not an oversight).

**Datasets used, and their real counts**:
- Amazon Reviews 2023 (McAuley-Lab, no formal data license, local non-commercial dev use
  under this project's established precedent): `Electronics`, `Video_Games`, `All_Beauty`,
  `Amazon_Fashion`, `Home_and_Kitchen`. Staged and published **186** reviews across **180**
  real products, each with a verified USD price and at least one real product photo (the
  strict gate this round's new imports are held to). Real measured gate-pass rates varied
  by category's actual price coverage: roughly 80% for `Electronics` with a large meta
  prefix, lower for `All_Beauty`/`Amazon_Fashion` (13-19% price coverage measured in
  Stage 0), consistent with the dataset's own real data, not a bug.
- Kaggle's `nadyinky/sephora-products-and-skincare-reviews` (genuinely CC BY 4.0, public
  attribution added to `app/trust/page.tsx`): staged **100** reviews; **0** published,
  because its real `product_info.csv` has no image URL column at all, so every row
  honestly fails the strict gate. This is the accepted, reported outcome from Stage 0's own
  finding, not a bug: this source's real contribution this round is staged review text
  (visible in `/admin` as "needs review"), not new product cards.
- Catalog totals after this work: **3,463** products, **16,738** reviews.

**Ranker results versus baseline**: a pairwise logistic regression trained on 42 real,
rule-labeled scenario pairs scored 100% held-out pairwise accuracy versus the baseline's
50%, clearing the planned activation margin. Reported honestly, not as a validated win: the
labeling rule's primary signal (average rating) is also one of the ranker's own features
directly, while the baseline does not share that same direct relationship, a real
methodological circularity confirmed by the learned coefficients themselves
(`ratingAverage` at 1.34, `priorityMatchScore` at only 0.15). `RANKER_ACTIVE` is
deliberately left unset; no live ranking path uses the learned ranker. A genuinely
meaningful test needs independently-sourced preference labels, out of scope here.

**Real bugs found and fixed along the way, not anticipated by the original plan**:
`scripts/kaggleResolve.ts` mishandling a fresh (uncached) Kaggle download; the strict gate
needing to be re-checked on every row of a listing, not just the first; `streamGzipJsonl`
crashing the whole process on an unhandled `'error'` event from a raw socket close (two
separate real failures: the retry logic itself, then this deeper stream-handling issue);
`push(...)` overflowing the call stack on Sephora's ~1.1 million real review rows; a stale
dev-server Prisma Client throwing `Unknown argument 'subcategory'` after Stage 1's schema
migration (an operational issue, not a code bug); and `/compare`'s AI recommendation never
being able to ground on real reviews at all, because `insight.matchReasons` has required a
`reviewerContextTags` signal no real importer has ever populated, confirmed to have been
broken for every real review in this catalog since whichever import first built that
feature.

**Reproduction commands**:
```
# Amazon Reviews 2023 (repeat per category; Electronics/Video_Games have the best price
# coverage, confirmed in Stage 0)
npm run import:amazon2023 -- --category Electronics --limit 80 --meta-prefix-limit 100000 --dry-run
npm run import:amazon2023 -- --category Electronics --limit 80 --meta-prefix-limit 100000 --publish

# Sephora (requires the Avast-cert workaround on this machine; see
# scripts/kaggle-sales-import/README.md)
npm run import:sephora -- --limit 300 --dry-run
npm run import:sephora -- --limit 300 --publish

# Ranker: generate labels, compute real features, train, compare to baseline
npm run ranker:build-eval-pairs
npm run ranker:dump-features
scripts\ranker-train\.venv\Scripts\python.exe scripts\ranker-train\train_ranker.py

# Full verification
npm run lint && npm run typecheck && npm test && npm run build
```

**What works**: real catalog growth across 5 Gen-Z-themed categories with verified prices
and photos; review-quality scoring wired into matching with zero behavior change for the
existing catalog; a real, tested, honestly-inactive trained ranker; data-driven subcategory
filtering (gaming); listed-price labeling; a genuinely reflowing mobile comparison layout;
a working, Groq-verified 3-line answer contract on both `/ask` and `/compare`.

**What is faked or incomplete, stated plainly**: `home_kitchen`'s subcategory data exists
but is too fragmented (35 values across 44 products) for a useful filter, so no filter was
built for it. Sephora contributes no new product cards this round, only staged review text.
The ranker is real but inactive, pending genuinely independent preference labels. The
mobile comparison layout's visual correctness (the "Best here" marker, the card reflow)
could not be checked in a real browser in this environment and is verified only at the
data/logic level, not visually. LLM answers remain non-deterministic by nature; an
identical request can occasionally return `evidenceLimited: true` even with strong real
evidence on file.

## Catalog cleanup: strict visibility gate, Amazon Reviews 2023 enrichment of existing products

**What changed.** `customerFacingWhere()` in `lib/matching/eligibility.ts` (still the single
gate) now also requires: a USD price above zero, at least one working non-placeholder image,
and at least 5 distinct, substantive reviews. `isCustomerFacingEligible()` mirrors it and
`npm run catalog:audit` fails if the two ever disagree. Hidden products and their reviews stay
in the database for repair. Defaults chosen: threshold 5 (`CATALOG_MIN_REVIEWS` overrides);
review counts are stored in `Product.qualifyingReviewCount` (recomputed by
`npm run catalog:refresh` and by the importer) so the gate stays one plain query; broken
images are flagged in `ProductImage.broken` by `npm run catalog:check-images`.

**What counts as a review.** `lib/catalog/reviewSubstance.ts`: at least 12 words, not spam
(contact details or promotion; a pasted link or the word "whatsapp" alone is fine), not
shipping-only, and a concrete firsthand observation (a number with a unit, two or more
product-observation words, or one plus a first-person, time-owned, or usage-context marker).
Distinct means same text after lowercasing and stripping punctuation, across all sources.
It is a heuristic; it errs toward rejecting. Verified purchase and helpful votes only choose
between reviews that already pass.

**Matching rule (Amazon Reviews 2023).** Only products that are published, U.S.-verified and
already hold an ASIN identifier. A parent_asin match takes all variants; a child-asin-only
match takes just that exact variant. Price or image repair also needs the dataset title to
agree with ours (every model number in our name present in theirs, enough shared words), so
similar names with different models or generations are skipped. ASINs from amazon.in
(Kaggle sales, grikomsn) or with no verified country are NOT matched against this U.S.
dataset, since an ASIN can be a different item per marketplace. Up to 25 reviews per product
from this source (`--max-per-product`), top-up only, so re-runs add nothing.

**Results (run 2026-11-13, shared database).**
Visible products by category, legacy gate (before) -> new gate before import -> after:
electronics 1900 -> 13 -> 80; headphones 24 -> 0 -> 0; clothing_accessories 22 -> 0 -> 18;
gaming_toys_hobbies 44 -> 0 -> 42; beauty_personal_care 14 -> 0 -> 13; home_kitchen 44 -> 0 -> 44;
total 2048 -> 13 -> 197. Recovered by the import: 184 (electronics 67, gaming 42, beauty 13,
clothing 18, home_kitchen 44); nothing that was visible became hidden. Reviews imported:
about 4,920 (Amazon 2023 reviews 185 -> 5107). Prices filled from metadata: 10; images: 3.
Hidden now (3,241 products, one primary reason each): not published 253, U.S. not verified
1,137, no valid USD price 1,842, too few reviews 9, no working image 0 (primary; 2,409 fail
the image check at all, mostly on products already hidden for another reason). 622 images
are flagged broken, almost all amazon.in `WEBP_` URLs that return HTTP 400.
Rerun check: a full Electronics rerun selected, staged and published 0 reviews; there are 0
duplicate (product, text) groups among Amazon 2023 reviews.

**Not fixable here, stated plainly.** About 1,764 Walmart-sourced Electronics products have
no title, price, photo or ASIN in their source, so they stay hidden. Headphones: 0 visible
(their ASINs are not in this dataset's Electronics file with a price). 52 leaked draft rows
from `lib/ingestion/adapters/manual-import.test.ts` (it never deletes its test products) are
counted in "not published"; they should be deleted and the test fixed. Prices are 2023
dataset snapshots, labelled "Listed price (Sep 2023)". The Playwright specs still assume the
old fictional fixtures and were not run.

**Rerun the import.**
```
npm run catalog:enrich-amazon -- --category Electronics   # or Video_Games, All_Beauty,
                                                          # Amazon_Fashion, Home_and_Kitchen, all
npm run catalog:check-images && npm run catalog:refresh && npm run catalog:audit
```
First run downloads (resumable) to `.cache/` (gitignored): about 6.5 GB reviews + 1.3 GB
metadata for Electronics, 8.3 GB + 3 GB for Home_and_Kitchen. A full Electronics scan takes
about 16 minutes. Add `--dry-run --max-products 40` for a sample.

**Summaries.** `lib/catalog/evidence.ts` ranks reviews (substantive first, then quality
score, attribute mentions, verified purchase, helpful votes). It orders the review lists and
picks the sample for the AI summary and the assistant. Summary lists are capped at 3 pros,
3 cons, 2 complaints, 2 use cases, each under 12 words. Not checked against the live Groq API.

## Moved the database to Neon

**Why.** The hosted Prisma Postgres database started refusing every connection with
`planLimitReached` (its free quota, most likely monthly operations, was used up by the
importers), which also took production down. Only the host was the problem: Prisma ORM is free
and the app already talks to Postgres through the standard `pg` driver, so the move is a
connection-string change, not a rewrite.

**What changed.** `neon init` and `neon deploy` linked the Neon project and wrote
`DATABASE_URL` (pooled) and `DATABASE_URL_UNPOOLED` (direct) into `.env`. Following the Neon
guidance for Vercel: `lib/db.ts` builds an explicit `pg` Pool on the pooled URL (max 5, or
`DATABASE_POOL_MAX`), logs idle-client errors instead of crashing, and registers it with
`attachDatabasePool` from `@vercel/functions`; `prisma7.config.ts` migrates over the direct
URL. `@neon/config`, `@neon/env` and `neon.ts` came from `neon init`; `.neon` is gitignored.
`neon init` also wrote the Neon MCP entry into `~/.copilot/mcp-config.json`, outside this
repo. If the site is deployed on Vercel, `DATABASE_URL` must also be set in the project's
environment variables or the live site stays broken.

**Data.** The old database could not be read, so Neon started empty. It was rebuilt from the
dataset files already cached locally, with `catalog:create-amazon` (about 150 to 300 new
listings per category, each with a USD price, a renderable image, a title, a brand, specs and
at least 5 distinct substantive reviews): 881 listings, all visible (Electronics 287,
Headphones 44, Home and kitchen 150, Clothing 150, Gaming 150, Beauty 100). The Electronics
and Home and kitchen review scans are capped (`--scan-limit`, 8M and 10M lines) because a full
scan is slow on this machine; that biases which reviews are picked but each listing still has
at least 5, and 2,554 of 2,555 images load. The earlier Walmart, Kaggle, Datafiniti and grikomsn
products, and the other process's `curated/*` products, are not in the new database.

**Two import fixes that mattered on a remote database.** Importing was one record at a time,
about 8 round trips per review, which is hours against a hosted database (774 reviews in 20
minutes). `stageRetailRows` now checks existing rows and inserts in batches, and
`publishEligibleRecords` publishes different products in parallel (same product stays
sequential, slug collisions retry once). Throughput went from about 40 to about 1,000
reviews a minute. Vitest's timeout is now 30 seconds for the same reason.

## Comparison fix, prompt revision, more review sources

**Root cause of "Not enough reviews" on /compare (reproduced on real data).** Three rules
disagreed. The catalog and picker admit a product with at least 5 distinct substantive review
texts. The comparison table (`computeInsight`) needs at least 3 keyword-tagged mentions per
priority. The AI endpoint sent the model only reviews tagged with the chosen priorities, with
no fallback. A visible Electronics product with exactly 5 qualifying reviews (6 on file) had 0
tagged reviews for 4 of the 5 priorities, so the table said "Not enough reviews yet" and the
model got "(no reviews specific to these priorities)" and returned no best match. A second,
separate bug: `/ask` grounding took the first 25 keyword matches by id, so "laptop" returned
laptop bags and memory before any laptop, and the answer was empty.

**Fix.** `lib/catalog/comparison.ts` is one availability rule (same eligibility gate, plus a
fresh count of distinct substantive review texts per product) used by `/api/compare/check` and
`/api/assistant/compare`. The model gets a small set of the strongest excerpts per product,
with priority-matching reviews first and the strongest substantive reviews as a fallback, plus
catalog facts (price with listed-price date, specs) and how many reviews cover each priority.
The AI call is optional: a failure returns a distinct code and `/compare` keeps its table. A
rate limit wrapped in the SDK's retry error is now reported as "busy". The table says "No
review evidence" instead of "Not enough reviews", a Side by side block (image, price, brand,
retailer rating, reviews on file, specs) is built only from catalog fields, and a stale link
names the unavailable item with a Remove button. A link now replaces the stored selection
instead of adding to a capped one. `/ask` grounding ranks matches by where keywords hit.

**Prompts** (`lib/assistant/prompts.ts`; v1 is the previous text, v2 the revision).
`npm run catalog:eval-prompts` runs both on the same examples (examples are now chosen from the
live catalog) with automatic checks plus reading the outputs. First run, on the old database:
product summary v1 49% vs v2 100% (v2 gives one attributed strength and one drawback, v1 gave
about ten bullets); priority match 75% vs 79% (a tie); comparison v1 93% vs v2 80%. The
comparison number was misleading: my first pair was an SSD against a phone case, and my check
credited v1's "trade-off" line as a reason to pick the other product, which v1 never gives. The
real v2 weakness was withholding a pick on a pair where battery and price had evidence, so the
comparison prompt was revised (pick on the priorities that have evidence, treat a missing one
as an evidence gap). **The revised comparison prompt has not been scored against v1.** The
re-run on the Neon catalog stopped when the AI provider's free daily limit (200,000 tokens) was
used up by my two evaluation runs. `DEFAULT_PROMPT_VERSIONS` stays v2 on the strength of the
summary result and the checks above. One live check of the revised comparison prompt did work
in the browser: it named the better monitor on a stated priority, in two short lines.

**Sources.** Amazon Review Data (2018) is wired in (`--release 2018`, source
`amazon_reviews_2018`, exact-asin match, cross-release de-duplication by normalized text,
review budget shared with the 2023 release). Its page names no data licence, only "please
cite" (Ni, Li, McAuley, EMNLP 2019), so it gets the same local, non-commercial treatment as
the 2023 release. Run on Electronics (20,994,353 lines, 331 products) it added only 11 reviews
to one product and skipped 47 duplicates: the two releases overlap and nearly every product is
already at the 25-review cap. Sephora: skipped; its `product_info.csv` has no image URL column,
so no listing can meet the verified-image rule.

**Verification** (`npm run catalog:verify-compare`, Chromium at 1280 and 375 pixels, against
`npm run start` plus a second server with an invalid AI key). The real catalog has no products
at exactly 5 reviews (they sit at the 25-review cap), so the script builds temporary fixtures:
copies of real products with exactly 5, 5 and 4 of their own strongest real reviews, deleted
afterwards. Passing: both 5-review products appear in the picker and the 4-review one does not;
images load, USD prices, the specs and facts rows, and no "Not enough reviews" text show for the
5-review pair and a many-review pair at both widths; a stale link names the unavailable product
and Remove clears it; with an invalid AI key the table still renders and the message says the
comparison is unaffected. Re-running both Electronics imports changed no count (reviews 21,532
before and after, zero duplicate (product, text) groups). **Not yet confirmed:** the 5-review
pair getting a successful AI recommendation and the "short" check on it (eight checks), blocked
by the same daily AI limit; one many-review pair did succeed.

**Unexplained.** Before the move, about 1,335 products and 20,000 reviews with config
`curated/<category>` were written to the old shared database between 11:22 and 11:45 PST, and
`.env` was rewritten at 12:40. Nothing in this repo produces them and I do not know what did.
No `curated` rows exist on Neon.

## Curated Amazon Reviews 2023 snapshot: products with 5+ reviews in all 9 categories

Problem: earlier Amazon Reviews 2023 imports gave most new products only 1 or 2 reviews,
too few for the AI summary, and some categories had almost nothing (sports 2 products,
tools 5, running shoes 6).

What was added:
- `lib/datasets/amazonCurated.ts`: pure routing, filtering, and selection helpers, with
  tests in `amazonCurated.test.ts`.
- `scripts/build-amazon-curated.ts` (`npm run build:amazon-curated`): streams a bounded
  prefix of each source file (600,000 meta rows, 3,000,000 review rows per Amazon
  category), keeps listings with a USD price, at least one https photo, and 200+ ratings,
  collects their reviews, and writes `data/curated/amazon-2023/<category>.jsonl.gz` plus
  `manifest.json`. Network only, never touches the database.
- `scripts/import-amazon-curated.ts` (`npm run import:amazon-curated`): loads those files
  through the existing `stageRetailRows` and `publishEligibleRecords` pipeline under the
  existing `amazon_reviews_2023` SourceRule. It creates that rule only if missing and never
  flips an existing one back on.
- `mapAmazonRowToRetailRow` gained an optional site-category override, since one Amazon
  category can feed two site categories.

Defaults chosen:
- Source: the same Amazon Reviews 2023 dataset already in use (amazon.com, so U.S.
  listings, USD prices). Same license position as before: local, non-commercial use only.
- 150 products per site category, up to 15 reviews each, at least 5 each. Result: 1,350
  products, about 20,000 reviews, 3.5 MB of gzipped files in the repo.
- Reviews under 60 characters are dropped; text is capped at 2,000 characters; `<br />`
  tags become line breaks. Reviews are picked most helpful first, then verified, then
  longest. All star ratings are kept, so 1-star reviews are included.
- Routing: Electronics rows with a "Headphones & Earbuds" breadcrumb go to headphones, the
  rest to electronics. Clothing rows with both "Shoes" and "Running" go to running shoes,
  the rest to clothing. Gaming mixes Video_Games and Toys_and_Games; tools mixes
  Tools_and_Home_Improvement, Automotive, and Pet_Supplies.
- At most 1/8 of a category's products may share one breadcrumb leaf (so phone cases
  cannot fill electronics), backfilled if there is room left.
- Price label is the same "Listed price as of 2023" snapshot label the earlier importer
  uses.

Known limits: prices are 2023 snapshot prices, not current. A listing whose ASIN already
existed in the catalog keeps its existing product and category; the new reviews attach to
it. A few source reviews share the same ASIN and timestamp and are counted as duplicates.

Loading speed: publishing is one row at a time with several database round trips each
(about 6 rows per second against the hosted database). `publishEligibleRecords` gained an
optional `config` filter so the loader can publish each category's staged rows in
parallel (about 44 rows per second). Categories never share products, so the parallel
loops never touch the same row. `--publish-only` skips the staging step for rows already
staged.

Result, checked in the database after loading: 1,350 products across the 9 categories,
each with a USD price, at least one photo, U.S. availability, and at least 5 reviews
(about 15 on average). About 20,000 reviews published, 0 left needing review. Database
size went from 56 MB to 116 MB. One headphones ASIN already existed under electronics, so
it kept that category.

Under the strict catalog gate (merged from main): the loader now calls
`refreshProductEligibility` for the snapshot's products after publishing, the same as
`scripts/enrich-from-amazon-2023.ts`, since the gate reads the stored
`qualifyingReviewCount`. After `npm run catalog:refresh`, 1,340 of the 1,350 snapshot
products pass (5+ distinct, substantive reviews); the other 10 (7 in gaming) stay hidden by
the gate. `npm run catalog:audit`: 0 gate disagreements, visible products 197 -> 1,520. The
snapshot's image URLs were not network-checked with `catalog:check-images`.

## Staying inside the Neon free plan: storage and network transfer

The free plan caps storage (about 0.5 GB), compute hours (about 100 a month) and network
transfer out. At the time of this change the database was 101 MB.

**Storage.** `DatasetImportRecord` was 43 MB, mostly a second copy of every review's text.
`publishEligibleRecords` now replaces a staged row's payload with `{}` once the row is live as a
Review (the row stays, because its `externalId` is what stops a re-run from staging the same
review again; nothing reads a published row's payload). `npm run catalog:compact` does the same
for rows published earlier and runs `VACUUM FULL` over the direct connection so the physical size
shrinks: the database went from 101 MB to 71 MB and the table from 43 MB to 14 MB. Re-running
both Electronics imports afterwards added nothing (21,532 reviews and 21,371 staged rows
before and after). Run it after any large import. The staged payload of an unpublished row is
kept because publishing needs it.

**Network transfer.** Four reads were loading far more than they used:
- `getPopulatedCategories` (home page, `/compare`, the navigation bar via `/api/categories`)
  loaded every eligible product to count them; it is now one `GROUP BY` returning one row per
  category.
- `aggregateRatingsBySlug` (`/api/products`) pulled a rating row for every review of every
  product, about 7,100 rows for the Electronics list; it is now one aggregate row per product,
  computed in SQL with the same rule as `lib/ratings.ts` (checked by `ratingsBulk.test.ts`, and
  the live `/api/products?category=electronics` response is byte-identical to the previous
  code's for all 287 products).
- `getMostReviewed` (home page) loaded the whole catalog with all images; it now ranks and limits
  in the database and loads only the products shown. Ranking is by `qualifyingReviewCount`, then
  the retailer's rating count, instead of total review rows.
- `/api/categories` and `/api/products` send `Cache-Control: public, max-age=60, s-maxage=300,
  stale-while-revalidate=600`, so the CDN answers most requests without touching the database.
  A fresh import can take up to a few minutes to show.

Not changed: `/api/products` still returns every product in a category with its images
(about 490 KB for Electronics), and `/api/insights` and product pages still read a product's
reviews on each view. Pagination of the `/find` list is the next saving if transfer gets tight.

## Community reviews, Ask RateIt defaults, trained priority ranker, low Neon usage

Scope of this pass: use only the catalog and reviews already stored. No external imports,
backfills or bulk review processing. New review rows exist only when a visitor submits one.

### Comparison
- Root cause of the broken comparison: the picker, the table and the AI each applied their own
  rule for what counts as comparable, so a pair could be offered that the AI then rejected, and
  a stale link in the URL had no handling. All three now use one eligibility rule
  (`customerFacingWhere()` plus the configured minimum of distinct, substantive reviews after
  dedupe, a USD price and a working image). The table is built from stored data only, so it
  stays usable when the AI fails. Stale selections show which product is unavailable, with
  Remove and a replacement search.

### Ask RateIt defaults (prompt version `ask-v1`)
- Offline evaluation (`npm run catalog:eval-prompts`) on the same 8 product and comparison
  cases, scored by automatic checks (answer first, attributed review detail, drawback or other
  choice, evidence gap, length). Current prompt: 63% mean. Proposed prompt: 90% mean. The
  current prompt often returned no answer when evidence was mixed or thin. The proposed one is
  the default. Small sample and automatic checks only, so this is a sanity check, not proof.
- Default questions: single product "Is this worth it for my budget?", "What's the biggest
  trade-off?" and one category question (for example battery for electronics). Comparison:
  "Which one fits my priorities better?", "What's the biggest trade-off between them?", "Is
  the pricier one worth it for my budget?".
- Answers are cached by sorted product ids, normalized question, priorities, budget, prompt
  version and each product's review version.

### Community reviews (deviation from the "no real accounts" status quo, documented)
- There are no accounts. Identity is an httpOnly cookie holding a random id, stored hashed.
  One review per product per browser (unique on product and author key). Clearing cookies loses
  the ability to edit or delete. This is the weakest part of the design and is stated to
  shoppers on the form, How it works and Trust pages. Real auth would replace it.
- Server validation (20 to 2000 characters, spam rejection), in-process rate limits (per author
  and per address; these reset on a cold start and are per instance, not global), moderation
  through the admin token (hide and unhide).
- Labeled "Rate It community review". Short or generic reviews are published but do not count
  toward comparison eligibility or Ask. Each write bumps `Product.reviewVersion`, which
  invalidates only that product's summary and answers.

### Priority ranker
- A small pairwise logistic-regression ranker trained in TypeScript (no new dependency) on
  hand-labeled scenarios, with family-grouped train and held-out splits. Filters run first.
  It is active only because it beat the rule-based baseline and a rating-only ranker on both
  held-out and cross-validation (activation margin 0.05). The baseline remains the fallback
  (`RANKER=baseline` forces it). Labels are few and written by one person, so treat the gain as
  indicative. Reproduce with `npm run ranker:label-cards` and `npm run ranker:train`.

### Neon usage
- `npm run catalog:snapshot` takes one bounded read for local work. A per-category evidence
  index is held in process for 10 minutes (3 statements to build, 0 to use), so ranking and
  product pages no longer load every review in a category. The home page's counts and featured
  products are kept in memory for 5 minutes.
- Observed SQL statements (`npm run catalog:measure`): product page 9 cold, 6 warm; AI summary
  0 on a cache hit, 4 on the one-time miss; uncached comparison question 3, repeated 0;
  review create 8, edit 9, delete 6; ranking 3 cold, 0 warm. No polling, scheduled jobs or
  per-product loops were added.

### Design
- Kept the existing loud sticker look and added two small animated GIFs (home hero, empty
  compare), each with a static PNG for reduced motion, lazy-loaded except the hero. Drawn from
  shapes, so no third-party artwork. Added the missing `--color-accent-warm` and `.price-tag`.

### Still faked or limited
- The old `/api/assistant/compare` route is no longer used by the UI. It is kept because the
  prompt evaluation imports its schema.
- Categories with few products that have 5 or more detailed reviews limit comparisons; run
  `npm run catalog:audit` for current counts.

## Optional accounts, anonymous reviews, review consent, real photo slider

Changes made at the owner's request after the pass above.

- Accounts are optional and exist only for community reviews. Nothing else requires one, and a
  review can always be written anonymously. This changes the earlier "no real accounts" stance;
  CLAUDE.md rule 5 was updated to match.
- Implementation, no new dependency: a `User` table (lower-cased email, display name, scrypt
  password hash with a random salt), a stateless session cookie signed with HMAC-SHA256
  (httpOnly, 30 days, `AUTH_SECRET`, or derived from `DATABASE_URL` when unset), so knowing who is
  signed in costs no query. Sign in is rate limited per address and per email; the in-process
  limits reset on a cold start. There is no email verification and no password reset yet: a lost
  password means a lost account. That is the biggest gap, and the next thing to add before real
  use. A stolen cookie works until it expires, since sessions are stateless.
- A signed-in reviewer is identified by account, so one review per product follows them across
  devices; they can post under their name or tick "Post anonymously" (the name is then not
  stored on the review). Existing anonymous browser reviews are not moved into accounts.
- Review use: the optional training checkbox was removed (and its column dropped). Every
  published community review is used, and the review form says so in plain words. Writing a
  review has two ways to use it: it changes the product's attribute evidence, which the ranker
  reads as features (immediately, with no retrain), and it is shown to Ask as an excerpt like any
  other review. `npm run community:export` writes all published community reviews (no name, email
  or id) as extra labeling and evaluation material for the ranker. The hosted language model is
  not fine-tuned on reviews, and the ranker is not retrained automatically.
- Home page: the cartoon GIFs were removed. A slow sliding row of real product photos replaces
  them (pauses on hover and focus, a scrollable static row under reduced motion), served from the
  same five-minute in-memory home data, so it adds no extra Neon reads.
- Home suggestion chips now open `/find` for a category and priority, ranked from review
  evidence, and appear only if at least 8 products each have 5 or more reviews mentioning that
  priority. Free-text search still goes to Ask. This replaced sending the chip text to the
  general assistant, which picked products by keyword on names and summaries without checking
  review coverage.
- The Ask default "topic" question is built from a topic every chosen product has 3 or more
  mentions for; with none, it is left out. A last-resort model (`qwen/qwen3.8-27b`, override
  with `GROQ_LAST_RESORT_MODEL`) is tried after the first two hit their daily limits.

### Ask RateIt example questions
- The three examples on /ask used to be fixed text. Two were not backed by the data: the catalog
  has no real phones (matches were chargers and accessories) and no running shoes. They are now
  chosen by the server from candidate examples, and an example is shown only if at least 6
  products of that type (matched on name, accessories excluded) each have 5 or more reviews that
  mention the topic. Served from the in-memory category index for 10 minutes, so it adds no
  Neon reads once warm. Today's examples: headphones for long flights, a durable game controller, a
  wireless mouse with long battery life. (An earlier laptop example was wrong: the check matched
  "Mouse for Laptop" listings. Matching now reads only the part of the name before "for", "with"
  or the first comma, and the catalog has no real laptops.)

### Ask RateIt: product choice and model cooldowns
- The free-text assistant used to choose products by keyword on names and summaries and showed
  about 2 reviews each, so "A game controller that holds up to heavy use" came back "not enough
  reviews". It now picks products by name (what the listing says it is), then by how many reviews
  mention the question's topics, from the in-memory category index, and shows more reviews per
  product, chosen for the topic. It falls back to the old keyword choice when the question names
  no product type.
- A rate-limited model is now skipped for as long as Groq says to wait (seconds for a per-minute
  limit, up to 30 minutes for a daily one), not a flat 5 minutes. That flat wait had kept a working
  model out of use after a brief per-minute limit.
- New logo: a lime review bubble with a pink star and a tilted coral "It" tag, also the tab icon.

## Shop button, header account, confetti, second logo, star animation

- Shop button on product cards, the product page and both compare layouts. It links to
  `/go/[slug]`, which looks up the stored ASIN and redirects to `https://www.amazon.com/dp/<ASIN>`.
  The address is fixed and the ASIN is checked against Amazon's format, so nothing a visitor
  types can change the destination. The lookup runs on click only (one small query), so showing a
  Shop button costs no database reads. No affiliate tag, so RateIt earns nothing from the click;
  the Trust page says so. All 870 customer-facing products have an ASIN today. A product with none
  returns 404 rather than a guessed link.
- Header: signed out shows a lime "Sign in" button; signed in shows an initial bubble and "Hi,
  <name>" with Sign out, like a marketplace. It reads the signed session cookie through
  `/api/auth/me` (no database query). `/account` is the sign in and sign up page.
- Confetti after a new review is posted (not after an edit): a dependency-free canvas burst of
  about two seconds, skipped under reduced motion.
- Logo, third version: the violet sticker-seal mark with a white star and a lime sparkle, and the
  wordmark "RateIt" in Pacifico (a cursive script, loaded with next/font so it adds no extra
  request to another host) in deep violet with a lime offset shadow. The pink underline was
  removed. It replaced the bubble-and-coral-tag version and the lowercase-with-underline version.
- Home page: the star-wave GIF was added and then removed at the owner's request, along with the
  small image helper and the script that drew it. The home page has no animated GIF now; its
  motion is the sliding row of real product photos.
- Products with no link: `npm run catalog:hide-no-link` lists (and with `--apply` hides) any
  customer-facing product whose Shop button has no valid stored ASIN, and accepts `--slugs` for
  products found to be dead on Amazon. Run today it found 0 of 870: every product has a
  well-formed ASIN. It does not contact Amazon, since checking whether a listing is still live
  would mean crawling a marketplace (CLAUDE.md rule 8). A listing Amazon has since removed can
  only be found by a person clicking Shop, then hidden with `--slugs`.

### Logo, final version (light header, gradient brush cursive)
- The dark-pill version and the outlined sticker version were dropped (the outline looked rough).
  The logo is now "RateIt" in Kaushan Script (a brushy cursive, loaded with next/font) filled with a
  purple-to-magenta gradient and no outline, beside a gradient four-point sparkle with a small pink
  twinkling one (also the tab icon). Chosen from nine cursive fonts compared side by side: the thin
  scripts lost legibility at header size. The twinkle stops under reduced motion. The tagline badge
  keeps its sparkles and softer shine sweep.

### Category symbols
- Each category tile on the home page now has its own sticker-style symbol (`components/CategoryIcon.tsx`):
  laptop, headphones, sneaker, cooking pot, pump bottle, t-shirt, dumbbell, game controller and
  wrench, on colored tiles with an ink outline and hard shadow. They are plain inline SVG (no
  image requests, no database reads) and hidden from assistive technology since the category name
  sits beside them. An unknown category gets a star. Only categories that have products appear on
  the home page, so running shoes, sports and tools show once they have stock.

## Nav menu, marketplace compare, Saved, Trust page, browser extension teaser

- Categories menu: it now closes at once when an item is chosen, when another nav link is used,
  on an outside click, on Escape, and on any page change (open state is tied to the page it was
  opened on, so no effect is needed). It fades in over 0.12 seconds and closes instantly; the fade
  is off under reduced motion.
- Compare page rebuilt in marketplace style. Products are shown as tiles (photo on white, brand,
  two-line title with the full title on hover, star rating with the number beside it, price), a
  three-slot "Your comparison" tray with empty slots, and a picker with Browse and Saved tabs. The
  result is one table: a card header per product (photo, brand, title, stars, price, Shop button,
  remove), then At a glance, Specs, and How reviews fit your priorities. "Lowest price", "Top
  rated" and "Most reviews" badges appear only when one product clearly stands out (a tie gets no
  badge, and a rating needs at least 3 rated reviews and a 0.1 gap). Phones get one stacked card
  per product. Noisy source spec fields (Units, Number Of Items, a repeated Brand, and similar)
  are left out of Specs. The old CompareFacts component was removed.
- Saved: the Compare page's Saved tab and the Saved page both group saved products by category;
  the Saved page has a "Compare N saved" link. The Saved page now makes one request for the whole
  list (`/api/products/by-ids`, three queries in total) instead of about three queries per saved
  product. A saved product in another category is offered with a "switch category" button (one
  small lookup, only when the Saved tab is open and such products exist).
- Trust page rewritten from what the site actually does: reviews come from the Amazon Reviews 2023
  research dataset (all labeled Marketplace, all "No disclosure stated" because the dataset has no
  such field), "Open original" opens the product's Amazon page (the dataset has no per-review
  link), prices are dated listed prices from the snapshot, the eligibility rule, the Shop button
  with no affiliate tag, the trained ranker and its caveats, the AI features, community reviews and
  accounts, what stays in the browser, what cannot be verified, and dataset credits. Removed: the
  Sephora credit (no Sephora data is in the live database), the forum, video and creator source
  types and the Reddit mention (none of that is shown), and the neutrality "if we ever" wording.
  Home page copy that said reviews come "from across sources" and "verified current USD price" was
  corrected to match.
- Browser extension: a "Coming soon" section on the home page. It is a concept only and says so:
  nothing can be installed, there is no release date, and no email or sign-up is requested. The
  picture is a generic sketch (blank product, three placeholder priorities, the site's own label
  words) with no real product, review, rating or price, captioned "Concept sketch only".
- The header is sticky only from the medium breakpoint up. On a phone it wraps to two or three
  rows (now with the Sign in button), and keeping that stuck to the top covered too much of the
  screen.

## Prices, dead Amazon pages, thin evidence in compare, and Neon

- Prices cannot be made "current" automatically. They come from a 2023 dataset snapshot. Matching
  Amazon's live prices would mean reading live Amazon pages, which is scraping a marketplace
  (CLAUDE.md rule 8, and against Amazon's terms), so it was not done. Honest changes instead:
  the dated "Listed price (Sep 2023)" label stays beside every price; the product page and the
  compare page now say Amazon's price today may differ and point to Shop on Amazon; and
  `npm run catalog:set-price` lets the owner enter a price they checked by hand on Amazon (dry run
  unless `--apply`; one product or a CSV of `slug,price`). Such a product shows "Checked on Amazon
  (month year)". This is a manual path for a few products, not a refresh of the catalog. The
  real automated route is Amazon's official Product Advertising API, which needs an approved
  Amazon Associates account and uses affiliate links (so it conflicts with the no-affiliate
  stance); it was not built without those credentials. CLAUDE.md rule 4 asks for a "verified
  current" USD price: today's prices are verified as listed prices from a dated snapshot, and are
  labeled as that.
- Amazon pages that no longer exist: RateIt cannot detect them (same reason). A "Link not working?"
  link under Shop buttons on the product page and in the comparison sends one small report
  (`/api/link-report`: one insert, stores only the product id, limited to 8 per address per hour
  and one per address per product per day). Reports hide nothing by themselves.
  `npm run catalog:link-reports` lists them, and `--hide-at N --apply` hides products with N or
  more; `--clear <slug> --apply` removes reports. Reports reuse the feedback table, so no
  migration. Open the Shop link yourself before hiding anything.
- "Not enough evidence" in compare: the table now says how many reviews actually mention a
  priority ("Only 2 reviews mention this, and we need at least 3 to judge it") instead of a bare
  "no evidence". When a picked priority is too thin for a product, a notice names it and offers one
  button to compare on the priorities every chosen product does have enough reviews for (one per
  topic, best covered first). The counts come from `/api/ask/topics`, which reads the in-memory
  category index: no database read once warm.
- Neon check: the database is 73 MB (reviews 37 MB, import staging 14 MB, review topic mentions
  11 MB), far under the free plan's storage. No leaked test products or rows from my test runs
  remain. The one account row is a real user and was left alone. The 14 MB `DatasetImportRecord`
  staging table is the only candidate for trimming and was kept, since it supports re-running
  imports. Nothing added here reads the database when a page loads: the new reads happen only on a
  click (report, price entry) or from the in-memory index.

### Follow-up: price wording, fallback link, smarter compare defaults

- The Shop button now reads "See today's price on Amazon", since the price beside it is dated. Prices
  render through one `PriceBlock`: the amount in bold and a small chip with an icon and text, either
  a clock and "Listed price (Sep 2023)" or a tick and "Checked on Amazon (month year)".
- The comparison's cheapest-price badge says "Lowest listed price", and "Lowest checked price" only
  when every price being compared was checked by hand (`isHandCheckedPrice`).
- `npm run catalog:price-sheet` writes `.cache/price-sheet.csv`: the 8 most reviewed products in each
  category (`--per N` to change), with the price shown now, the Amazon link and an empty `price`
  column. Fill the column in a spreadsheet and run `npm run catalog:set-price -- --csv
  .cache/price-sheet.csv --apply`; rows with no price are skipped. The sheet is a convenience: the
  person checking prices is the owner, not this code. The most reviewed products include digital
  gift cards (fixed face-value prices), which may deserve removal from the catalog as non-products.
- After a "Link not working?" report, the reporter is offered a plain Amazon search for the product
  (brand and short name), so a removed listing still leads somewhere useful. Automatic hiding by
  report count was NOT built: counting distinct reporters needs a stable hash of each address, which
  conflicts with the Trust page's promise that a report stores only the product. The operator
  script (`catalog:link-reports --hide-at N`) remains the way to act on reports.
- Compare defaults: when the shopper has not chosen priorities (and the link did not name any),
  the page swaps priorities the chosen products have too few reviews for with the ones they have the
  most reviews for, and says so; any touch of the priority chips stops it. Product tiles carry a
  "Reviews cover ..." line (topics with at least 5 reviews), computed from the in-memory category
  index inside `/api/products`, so it adds no database read once that index is warm.
- Not done: importing more reviews per product (needs the dataset file locally and more storage;
  every product has about 25 today), and automatic price refresh (needs Amazon's affiliate product
  API and an approved Associates account).

### First batch of hand-checked prices (2026-11-21)
- The owner had Claude in Chrome open 43 product pages from `catalog:price-sheet` in their own
  browser (read-only, one page at a time) and returned prices; 11 were applied with
  `catalog:set-price`. They now show "Checked on Amazon (Nov 2026)". These 11 are the only
  hand-checked prices; the other products still show the 2023 listed price. Results of the 43:
  12 ok, 11 currently unavailable, 9 page not found, 8 where the page showed a different variant or
  product than the dataset's name, 2 with no price shown, 1 with only a used offer.
- One ok price (the storage cubes) was held back because the page defaulted to a different color and
  pack size than the dataset's product. Rows whose Amazon page now shows a different product (for
  example a 16GB 2-pack where the dataset has a 64GB card) are candidates for hiding, since the Shop
  link would show the shopper something other than what RateIt describes. The 9 "page not found"
  products are candidates for hiding after a manual look at a few of the links.

## Review quality over quantity

What was built, and what each piece does and does not do.

- Measuring: `npm run catalog:quality-report` rolls up, per category and in the database (review text
  never leaves it), the detailed share, average length, how many reviews say how long they used the
  product, repeats within a product, and reviews whose exact text also appears on other products
  (Amazon shares reviews across variants). First run: every imported product reads 100% detailed,
  because the import kept only detailed reviews, so that number only becomes informative for
  community reviews and for future imports. The numbers that vary today are length (86 to 182 words
  on average by category) and the share that say how long (20 to 40%). 8 reviews (4 distinct texts)
  appear on more than one product. `--hide-below 0.3 --apply` can hide products with a thin share.
- Checking the checker: `npm run catalog:quality-sample` writes 30 random reviews to a CSV with the
  code's verdict kept in a far column; you answer y or n; `--score` reports agreement, how often the
  code is too generous or too strict, and every disagreement. Run it monthly and adjust
  `lib/catalog/reviewSubstance.ts` where you and the code differ. (Cadence is a practice for the
  owner, not something the site claims.)
- Visible quality: reviews that pass the substance rule lead and carry no label (a "Detailed review"
  chip was added and then removed at the owner's request); short ones fold behind "N short
  reviews" and a short community review is marked "Short review, not counted". The home section is now "Backed by detailed reviews", ranked by detailed reviews and not total
  volume. The cards show no review count (the "N detailed reviews" chip was removed at the owner's
  request), and the retailer's rating total was dropped from them.
- Writing help: while a review is typed, four checks (what you used it for, how long, a concrete
  detail, a downside) fill a meter, a short tip names the next step, and a chip says whether it will
  count. It uses the server's own substance rule, never blocks posting, and does not reward length.
- Reporting: "Report this review" on community reviews (not your own) with five reasons. One insert
  per report, limited to 10 per address per hour and one per review per day; stores the review id
  and the reason, not who sent it. `npm run catalog:review-reports` lists reported reviews with
  their text; `--hide-at N --apply` or `--hide <id> --apply` hides through the same moderation code
  as the admin page (recounts the product, refreshes its summaries); `--clear <id> --apply` removes
  reports. Reports reuse the feedback table, so no migration.
- Source clean-up: `npm run catalog:hide-nonproducts` hid 17 listings that are not reviewable
  products (digital gift cards and codes, subscriptions, and UK, German or European editions of
  games). The 9 listings the price check found "page not found" and 2 whose Amazon page now shows a
  different product (a 16GB card for our 64GB card; a different Avantree model) were hidden with
  `catalog:hide-no-link --slugs`. That is 28 products hidden; the catalog went from 870 to 842.
  All are reversible by setting status back to "published". Cross-product duplicates are reported,
  not collapsed (8 reviews, nothing to merge). No automatic hiding by thin share happens unless you
  run the report with `--hide-below`.
- Not rewarding volume: there are no review counters, badges or streaks for writing reviews, and one
  review per product per account (or browser) stays. Keep it that way: rewards for count push people
  toward quick, low-effort posts.

## Keeping links working: policy and tools

- Policy: "page not found" hides the product at once (its Shop link is broken). "Currently
  unavailable" keeps the product (the listing exists, it is often temporary, and the reviews still
  help comparisons) and hides it only if it was already recorded unavailable 30 or more days earlier.
  A page that shows a different product or variant is kept and recorded, and hidden only if the
  owner asks (`--hide-mismatch`). Price changes above 40% are held for a person.
- The goal is "no known dead links", not "only verified links": checking every listing would mean
  crawling Amazon, which this project does not do, and a catalog of only freshly checked products
  would be a few dozen items.
- `npm run catalog:apply-checks -- --results <csv>` applies a batch from the browser assistant
  (n,price,note), matched to products by row number in the price sheet. Dry run unless `--apply`;
  records every check with its date in the feedback table (no migration) so the next check can
  compare. Its decision rules are pure and tested (`lib/catalog/listingChecks.ts`).
- `npm run catalog:price-sheet` now lists what shoppers see first (the ranker's order for each
  category's default priorities, not alphabetical), skips products checked in the last 30 days, and
  has `--recheck` for products last found unavailable 30 or more days ago. It keeps the previous
  sheet as `price-sheet.previous.csv`.
- Every Shop button (product page, comparison, Find cards, Saved) now has "Search Amazon instead"
  and "Link not working?" under it. The search link is a plain Amazon search for the brand and
  short name, always visible, so a dead listing still leads somewhere. No database read.
- Baseline recorded: the 31 listings from the first batch that were not hidden or priced (11
  currently unavailable, 6 different product or variant, 2 no price shown, 1 used-only, and 11
  already-checked prices) now have dated check records. Row 37 (storage cubes, a different variant)
  was left out on purpose. Nothing is due for a re-check until about a month after those dates.
- Not done: hiding the Twin XL sheet set that a shopper reported and the price check flagged as a
  different product. It is a judgment for the owner, and the real report was left in place.

## Link maintenance routine (the plan, as commands)

Chosen because dead listings cannot be predicted from the data (the nine "page not found" listings
had newest reviews from 2019 to 2023, the same spread as the working ones), and because checking
every listing means heavy automated browsing of Amazon. So: check what shoppers see first, let
shoppers report the rest, re-check "unavailable" monthly, and keep a fallback on every Shop button.

- Once per batch (about 15 minutes): `npm run catalog:price-sheet` makes the sheet and also writes
  `.cache/check-prompt.txt`, the full prompt with the rows inside (`npm run catalog:check-prompt`
  rebuilds it from the current sheet). Paste it into Claude in Chrome on amazon.com, say "continue"
  after each 10 rows, save the CSV it returns, then `npm run catalog:apply-checks -- --results
  <file>` (dry run) and again with `--apply`. Do not make a new sheet before applying a batch: results
  are matched by row number. Stop at the first CAPTCHA.
- Weekly (about 5 minutes): `npm run catalog:weekly` is read-only and shows coverage, broken-link
  reports, reported reviews, and unavailable listings due for a re-check, then lists the commands to
  run. Open a reported product's Shop link yourself before hiding it.
- Monthly: `npm run catalog:price-sheet -- --recheck` lists products last found unavailable 30 or
  more days ago.
- Stop going deeper than about 150 products: past that, the products checked are ones few shoppers
  open. Coverage today is 31 of 842 products (4%); the prepared 48-row batch would make it 79.
- Not automated: nothing here runs on a schedule. A reminder is the owner's to set.

## Step 1: prices older than 30 days are not shown (investor-credibility pass)

- Rule: a price is shown only if it was checked within 30 days (`PRICE_FRESH_DAYS` in
  `lib/formatPrice.ts`). Older, or with no check date, the page shows "Price unavailable" and, beside
  it, "Last checked Sep 2023" (or "Last checked date unknown"). A price entered by hand that is still
  fresh keeps its "Checked on Amazon (month year)" label, and goes back to "Price unavailable" once it
  is 30 days old. This follows CLAUDE.md rule 4 (a price must be verified current, or the page says
  "Price unavailable"). The stored price is kept, so checking it again brings it back.
- One rule, in one place. `formatPrice`, `priceDisplayLabel` and the new `hasCurrentUsdPrice` all take
  the check date as a required argument, so a caller that forgets it fails to compile, and a price
  shown without its date is not possible. Cards, the product page, the comparison, the home page,
  and the facts given to the AI all go through them.
- Consequences, on purpose: (1) the comparison's lowest-price badge needs two products with current
  prices; (2) budget filters ("under $50", and the ranker's budget filter) only include products with
  a current price, because using an old price to filter while showing "Price unavailable" would be a
  guess; the Find page says so when a budget is chosen; (3) the AI is told "Price unavailable (Last
  checked Sep 2023)" and its prompt version moved to `ask-v2`, so saved answers that quoted an old
  price are not reused; (4) the price tag on the product page is a quiet dashed tag when there is no
  current price.
- Not changed: the eligibility gate. A product with a stored USD price stays eligible even when that
  price is too old to show, because rule 4 allows an explicit "Price unavailable" state. The ranker
  still compares stored prices within a category (all from one snapshot) for its value feature.
- Honest effect: almost every product now says "Price unavailable". That is the true state of the data
  (prices are from a 2023 snapshot), and the fix is to check prices (`catalog:price-sheet`,
  `catalog:apply-checks`), not to show old ones.
