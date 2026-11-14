# RateIt

A product discovery and review matching site: it reads real review evidence and matches
it to a shopper's own stated priorities. Began as a UC Berkeley ENGIN 183C (Connected Life
Challenge Lab, Fall 2026) project and remains a non-commercial build. See `CLAUDE.md` for
the product rules this repo follows, and `DECISIONS.md` for every default chosen and
everything that is faked, stubbed, or still needs real credentials to finish.

The catalog spans 9 categories (headphones, running shoes, electronics, home and kitchen,
beauty and personal care, clothing and accessories, sports/fitness/outdoor, gaming/toys/
hobbies, and tools/automotive/pet supplies). Customer-facing data is real, with verified
U.S. availability; a separate fictional fixture set exists only for local development and
tests, and is never shown on a customer-facing surface. Real review data can be added
through the ingestion pipeline (`/admin/import`) or the dataset importers under `scripts/`;
see "Ingestion" below.

**Readiness**: deployed to Vercel with a real Postgres database (see "Database" below). No
real auth provider is wired up yet, and Amazon and Google review sources beyond the named,
locally-imported datasets are honest stubs, not live integrations. Reddit has a real,
working collector against Reddit's own API, but it also needs credentials not currently
configured. Each of these needs an account, credentials, or approval only the project owner
can obtain; see `DECISIONS.md` for exactly what each one requires.

## Stack

Next.js 16 (App Router) with TypeScript and Tailwind CSS v4. Prisma 7 + Postgres (driver
adapter `@prisma/adapter-pg`) for both local development and production; see "Database"
below for exactly how local dev connects. Core matching (`/find`, `/products/[id]`, `/compare`) is
simple, explainable rule-based logic in `/lib/matching`, not a machine learning model. AI
(via the Vercel AI SDK, currently Groq's Llama 3.3 70B) is layered on top for natural-language search (`/ask`,
also reachable from the Home search bar) and a grounded per-product summary, both optional
and both degrading cleanly without an API key.

Visual identity: warm off-white background, purple as the primary brand color, with coral,
sunshine, and mint as supporting accent colors for category badges (`app/globals.css`). A
small original SVG star mascot (`components/mascot/`) animates with plain CSS: a brief jump
beside the Home headline, a wave while `/ask` is thinking, and a celebratory bounce toast
when a product is saved. All mascot and loading/empty-state animation is original CSS/SVG,
not a sourced GIF, and is disabled under `prefers-reduced-motion: reduce`.

## Database

The app runs on Neon Postgres (free plan works). Prisma ORM talks to it through the standard
`pg` driver, which is what Neon recommends on Vercel. Two connection strings are used:
`DATABASE_URL` is Neon's pooled string and is used by the app and the importers;
`DATABASE_URL_UNPOOLED` is the direct string and is used only for migrations
(`prisma7.config.ts`). Local development and production share one database unless you create
a Neon branch (`neon checkout <name>`) for local work. See DECISIONS.md, "Moved the database to
Neon".

## Run it locally

```bash
npm install
npm i -g neon@latest         # one-time: the Neon CLI
neon login                   # one-time: opens a browser
neon deploy                  # writes DATABASE_URL and DATABASE_URL_UNPOOLED into .env
npx prisma migrate deploy --config prisma7.config.ts   # creates the tables
npx prisma db seed --config prisma7.config.ts          # fixture data for dev/tests, not customer-facing
npm run dev
```

If you deploy on Vercel, also set `DATABASE_URL` in the project's environment variables.
The catalog itself is not in the repo: build it with the `catalog:*` commands below.

Open [http://localhost:3000](http://localhost:3000). `npx prisma studio` opens a local
data browser against the same database if you want to inspect it directly.

### Enabling the AI assistant (`/ask`, product-page summaries), optional

Everything else works with zero configuration. To enable the AI features:

```bash
cp .env.example .env.local
# edit .env.local and set GROQ_API_KEY=gsk_... (free key at console.groq.com)
npm run dev
```

Without a key, `/ask` shows a plain "not configured" message and the product-page AI
summary section simply does not render, instead of either one erroring. Each query or
summary that does run is a real call to Groq's API (`openai/gpt-oss-120b`, via the
Vercel AI SDK), grounded only in reviews actually stored in the database and filtered
server-side so it can never cite a product or review id that does not actually exist
there. Product-page summaries are cached per product and only regenerated when that
product's review count changes.

### Enabling admin (`/admin`, ingestion status and the import form), optional

```bash
# in .env.local
ADMIN_ACCESS_TOKEN=any-random-string-you-choose
```

Without this set, `/admin` shows a plain "not configured" page. With it set, `/admin`
redirects to a login form that accepts that token and sets a cookie. This is a single
shared secret, not a real account or role system; see `DECISIONS.md`.

### Enabling the real Reddit collector (`/admin/import`, "Import from Reddit"), optional

This pulls real review content through Reddit's own official Data API (OAuth2), never by
scraping pages or running a browser. Without credentials it reports "not configured" and
imports nothing; nothing falls back to fake data.

1. Go to [reddit.com/prefs/apps](https://www.reddit.com/prefs/apps) and create an app.
   Choose type **script**. Any name works; for "redirect uri" use `http://localhost`.
2. After creating it, copy the string under the app's name (the client id) and the
   "secret" field (the client secret).
3. In `.env.local`:
   ```bash
   REDDIT_CLIENT_ID=the-client-id-from-step-2
   REDDIT_CLIENT_SECRET=the-secret-from-step-2
   REDDIT_USER_AGENT="rateit:research-import:v1 (by /u/your-reddit-username)"
   ```
   `REDDIT_USER_AGENT` must be unique and descriptive per Reddit's API rules; generic
   defaults get throttled. Verify Reddit's current Developer Terms and Data API Terms at
   redditinc.com before relying on this beyond personal or research use; access and
   pricing for anything commercial have reportedly tightened and may need a separate
   agreement with Reddit.
4. Run an import, either from `/admin/import` (post URL + the RateIt product slug it
   belongs to) or from the command line:
   ```bash
   npm run import:reddit -- "https://www.reddit.com/r/headphones/comments/abc123/..." nimbus-anc
   ```
   Reddit has no product identifiers, so you must name the right product slug yourself;
   this never guesses. Re-running the same post is safe: already-imported comments are
   skipped as duplicates, so only new ones get added. A second import for the same post
   while one is still running is rejected rather than racing it.

Per-provider permission rules (storage, display, AI processing, retention/refresh/
deletion) live in the `SourceRule` table, seeded by `prisma/seed.ts`, and are actually
enforced: the ingestion engine refuses to store content for a provider marked
`storageAllowed: false`, and the AI assistant, product summaries, and compare
recommendation all exclude any provider marked `aiProcessingAllowed: false`. See
`DECISIONS.md` for the exact seeded values and the honest uncertainty noted for Reddit's
commercial-use terms specifically. Any URL an adapter is given is checked against
`lib/security/ssrf.ts` (allowlist plus a resolved-address check against private, loopback,
link-local, and cloud-metadata ranges) before it can drive a network call.

### Catalog eligibility and repair (`npm run catalog:*`)

A product is shown to shoppers only when it has a verified USD price above zero, a working
non-placeholder image, and at least 5 distinct, substantive reviews (set `CATALOG_MIN_REVIEWS`
to change the 5). One shared filter, `customerFacingWhere()` in `lib/matching/eligibility.ts`,
enforces this on every page and API. Hidden products stay in the database for repair.

```
npm run catalog:audit                       # visible and hidden counts by category and reason
npm run catalog:audit -- --save before.json # snapshot, then later: --compare before.json
npm run catalog:refresh                     # recompute review counts after any manual change
npm run catalog:check-images                # flag image URLs that no longer load
npm run catalog:compact                     # free storage: scrub published staging rows, then VACUUM FULL
npm run catalog:enrich-amazon -- --category Electronics --max-products 40 --dry-run
npm run catalog:enrich-amazon -- --category Electronics   # the full, repeatable import
npm run catalog:enrich-amazon -- --category all
npm run catalog:enrich-amazon -- --category Electronics --release 2018   # older release, deduped
npm run catalog:create-amazon -- --category Electronics --dry-run        # add new complete listings
npm run catalog:eval-prompts                # current vs revised LLM prompts, same examples
npm run catalog:verify-compare              # browser check of /compare (needs two servers, see script)
```

`catalog:enrich-amazon` adds reviews for products we already have from Amazon Reviews 2023
(matched by ASIN only), fills a missing price or image when the dataset's own title agrees
with ours, and recomputes eligibility. Files are cached in `.cache/` (gitignored) with
resumable downloads. Re-running adds zero duplicate reviews.

### Streaming dataset importer (`npm run dataset --`), optional

Reads external research datasets in bounded, streamed pages (never a full download, never
the whole dataset in memory) via Hugging Face's datasets-server REST API, in Node/
TypeScript, no Python required:

```bash
npm run dataset -- inspect --source imdb_dataset
npm run dataset -- import --source imdb_dataset --limit 1000 --dry-run
npm run dataset -- import --source imdb_dataset --limit 10000 --batch-size 500
npm run dataset -- import --source imdb_dataset --resume
npm run dataset -- status --source imdb_dataset
```

Supported `--source` values: `amazon_dataset`, `yelp`, `google_local`, `imdb_dataset`.
Only `imdb_dataset` is actually streamable right now; the other three are real, researched,
and intentionally disabled (see `DECISIONS.md` for exactly why each one is blocked: no
Parquet/datasets-server support, or no rights-clear source). `inspect` explains each one.
`--limit` defaults to 50 and is capped at 5000 unless you also pass
`--confirm-large-import`. Imported rows never touch product pages, `/ask`, or `/compare`:
every source's `SourceRule` (same table and enforcement the Reddit collector uses) has
`displayAllowed: false` and `aiProcessingAllowed: false` today, by design, since none of
these four sources have confirmed permission for that. IMDb rows preserve their original
`"neg"`/`"pos"` sentiment label; nothing is ever converted into a star rating.

### Curated Amazon Reviews 2023 snapshot (`data/curated/amazon-2023/`), optional

A small, committed slice of Amazon Reviews 2023 (amazon.com, so U.S. listings with USD
prices) covering all 9 categories. Every product has a price, at least one real photo, and
at least 5 real text reviews, so the AI summary has enough to read. Counts per category are
in `data/curated/amazon-2023/manifest.json`.

```bash
npm run import:amazon-curated -- --dry-run      # counts only, touches nothing
npm run import:amazon-curated -- --publish      # stage + publish into the database
npm run build:amazon-curated                    # rebuild the snapshot from the source files
```

The loader is safe to re-run: rows already staged or published are skipped.

### Kaggle Amazon reviews cloud worker (`workers/kaggle-amazon-import/`), optional, cloud-only

A separate Python worker (kagglehub is Python-only) that downloads from
`cynthiarempel/amazon-us-customer-reviews-dataset` and POSTs normalized batches to
`/api/admin/import/amazon-kaggle`, which stages them into `DatasetImportRecord` using the
same `SourceRule` gate as everything else above. This is deliberately **not** a dependency
of this Next.js app: it lives entirely in `workers/kaggle-amazon-import/`, with its own
`requirements.txt`, so the main app's dependency tree stays Node-only.

This worker must run in a real cloud job (a GitHub Actions workflow is included,
`.github/workflows/kaggle-amazon-import.yml`), never on a contributor's own machine — see
`workers/kaggle-amazon-import/README.md` for exact setup, deployment, and running
instructions, and for why. **Storage is disabled as shipped**: this project could not
locate the named Kaggle dataset's own license, and the official dataset this kind of
mirror typically derives from has a Hugging Face copy marked withdrawn by the data
provider's own decision (see `DECISIONS.md`). Only `--dry-run` (which persists nothing) is
currently permitted; a real import gets a clear 403 explaining why until a human confirms
rights and updates the `amazon_kaggle` `SourceRule` row.

## Checks

```bash
npm run lint        # ESLint
npm run typecheck   # tsc --noEmit
npm test            # Vitest integration tests (matching logic, traceability, conflicts)
                     # these run against the real seeded database; seed it first
npm run build       # Next.js production build
npm run test:e2e    # Playwright: core flow, accessibility (axe), admin, saved items
```

`workers/kaggle-amazon-import/` has its own, separate test suite (`pytest`, 17 tests, all
mocked, no real Kaggle/network calls) — run it from inside that directory after
`pip install -r requirements.txt`. It is not part of `npm test` since it is a different
language's dependency tree entirely, kept out of the main app on purpose.

All five should pass clean before shipping a change. `npm run test:e2e` builds and starts
a production server on port 4321 automatically; it also writes screenshots to
`qa-screenshots/` (gitignored) for Home, `/find`, and a product page at 375px and 1280px.

## Project structure

```
/app                      routes: /, /find, /products/[id], /compare, /how-it-works,
                           /trust, /about, /feedback, /ask, /saved, /admin, /admin/import
/app/api/insights          POST: priorities + productId(s) -> ranked insight objects.
                           Source-agnostic: this is the seam a browser extension could
                           call later instead of this website's own pages.
/app/api/products          GET: published products in a category, with a real computed
                           rating.
/app/api/products/[slug]   GET: one product by slug, for the saved-items page.
/app/api/feedback          POST: saves a feedback form submission to the database.
/app/api/assistant         POST: free-text need -> grounded LLM recommendation, reading
                           the live database. Needs GROQ_API_KEY.
/app/api/admin/import      POST: runs the manual_import ingestion adapter. Token-gated.
/app/api/admin/import/reddit POST: runs the real Reddit Data API collector for one post
                           URL + product slug. Token-gated.
/app/api/admin/import/amazon-kaggle  POST/GET: receives already-downloaded batches from
                           workers/kaggle-amazon-import/ and reports status/resume offset.
                           Token-gated. Never downloads anything itself.
/app/api/assistant/compare POST: AI-assisted comparison recommendation for 2 to 4
                           selected products, grounded only in their relevant reviews.
/app/api/health            GET: database connectivity and AI/admin configuration state.
/components                shared UI: PriorityChips, FitBadge, ReviewCard, ConflictPanel,
                           CompareView, SourceChip, SaveButton, EmptyState, CompareTray,
                           HeroSearch, and more
/components/illustrations  custom animated SVG placeholder art (no stock or AI photos of
                           products without a real, verified photo; see DECISIONS.md)
/lib/matching               server-only, DB-backed, category-aware matching functions
/lib/matching/categories.ts pure category config, safe to import from client components
/lib/ingestion               SourceAdapter interface, the ingestion engine (validate,
                           dedupe, match-or-create, persist), manual_import and reddit
                           (both real) and Amazon/Google (typed stubs) adapters
/scripts/import-reddit.ts    CLI alternative to the admin UI for a Reddit import
/lib/datasets                 streaming importer for external research datasets (Hugging
                           Face datasets-server client, per-source registry with
                           researched license/availability, checkpointed import engine)
/scripts/dataset-cli.ts       `npm run dataset --` inspect/import/status commands
/lib/datasets/kaggleAmazon.ts validates and stages batches from the Kaggle cloud worker;
                           never calls kagglehub or any Kaggle endpoint itself
/workers/kaggle-amazon-import/  separate Python cloud worker: the only place allowed to
                           call kagglehub for real; its own requirements.txt, Dockerfile,
                           and pytest suite, kept out of the main app's dependency tree
/.github/workflows/kaggle-amazon-import.yml  manual-trigger-only cloud job definition for
                           the worker above; never executed by this project itself
/lib/assistant               grounding context builder, the per-product AI summary, and
                           the compare-view AI recommendation
/lib/ratings.ts              honest rating aggregation from this app's own stored reviews
/lib/catalogStats.ts          real, live counts (products, reviews, by source type) used
                           on the homepage; never a fabricated coverage number
/lib/savedItems.ts           localStorage-based saved items (no account system yet)
/lib/compareSelection.ts      localStorage-based "add to compare" tray (no account system)
/lib/security/ssrf.ts         domain allowlist + resolved-address guard against private,
                           loopback, link-local, and cloud-metadata ranges
/lib/db.ts                   the shared Prisma client
/lib/types.ts                 shared data model
/prisma/schema.prisma         the real data model: Product, Review, ingestion run/issue
                           tracking, the AI summary cache, feedback
/prisma/seed.ts                loads fixture data for local dev/tests into the database
/data/categories/              one category config per file, 9 today: priorities,
                           synonyms, tags (config, not data; stays as code, loaded by
                           lib/matching/categories.ts). CategoryId is a plain string, not
                           a fixed union, so this list is the real source of truth.
/data/products.json             fixture data for local dev/tests, consumed by the seed
/data/reviews.json               script, not read by the app directly anymore, never
                           customer-facing
/e2e                       Playwright smoke, accessibility, admin/saved, and screenshot
                           specs
/reference                 drop prototype screenshots and slide exports here
proxy.ts                   gates /admin and /api/admin behind ADMIN_ACCESS_TOKEN
```

Adding another product category is a data and config task (a new file under
`data/categories/`, plus product and review data), not a rewrite of the matching logic;
the catalog expansion to 9 categories in this pass added no new matching code, only config
and seed data. Subcategories (e.g. "phones" under electronics) are not modeled yet: each of
the 9 categories is flat.

## Deploy

Deployed to Vercel (project `rate-it`), with a real Postgres database connected through the
Vercel Marketplace. `npm run build` runs `prisma migrate deploy` before `next build`, so
every deploy applies any new migration automatically using Vercel's own injected
`DATABASE_URL`. `GROQ_API_KEY` and `ADMIN_ACCESS_TOKEN` are optional environment
variables for the AI and admin features respectively, set per environment in the Vercel
project settings. Not production-ready as a real commercial product as-is; see "Readiness"
above and `DECISIONS.md` for what is still faked, stubbed, or local-only (the NC-licensed
and scraped Kaggle datasets' `SourceRule` flags must be flipped to `false` before any real
public/commercial use).
