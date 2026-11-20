import Link from "next/link";
import { HeroSearch } from "@/components/HeroSearch";
import { CategoryIcon } from "@/components/CategoryIcon";
import { ProductPhoto } from "@/components/ProductPhoto";
import { ttlMemo } from "@/lib/cache/memo";
import { Sparkle } from "@/components/Sparkle";
import { ExtensionTeaser } from "@/components/ExtensionTeaser";
import { getCategoryIndex } from "@/lib/catalog/categoryIndex";
import { mentionCount } from "@/lib/ranking/evidence";
import { getCatalogStats, getMostReviewed, getPopulatedCategories, getProductsWithPhotos } from "@/lib/catalogStats";
import { getCategoryConfig } from "@/lib/matching/categories";
import { formatPrice, priceDisplayLabel } from "@/lib/formatPrice";
import { shortProductName } from "@/lib/productDisplayName";

export const dynamic = "force-dynamic";

const TILE_BADGES = ["badge-purple", "badge-lime", "badge-hotpink", "badge-coral", "badge-sunshine", "badge-mint"] as const;

/** The review count floor for the homepage "Most reviewed" section: chosen directly from
 * this catalog's real review-count distribution (see DECISIONS.md), not an arbitrary
 * round number. Fewer than this many real reviews is not a credible "featured" signal. */
const MOST_REVIEWED_MIN_REVIEWS = 5;
const MOST_REVIEWED_MAX_CARDS = 4;

/** A suggested search is shown only when the reviews can back it: at least this many products
 * in the category each have at least this many reviews that mention the priority. */
const SUGGESTION_MIN_PRODUCTS_WITH_EVIDENCE = 8;
const SUGGESTION_MIN_MENTIONS = 5;
const MAX_SUGGESTIONS = 5;

export interface SearchSuggestion {
  label: string;
  href: string;
}

/**
 * Each suggestion opens /find with that category and priority already ranked from review
 * evidence (no AI, no extra database read once the category index is warm), and is offered only
 * if enough products have enough reviews about that priority.
 */
async function buildSearchSuggestions(categories: { category: string; label: string; count: number }[]): Promise<SearchSuggestion[]> {
  const suggestions: SearchSuggestion[] = [];
  for (const cat of categories) {
    if (suggestions.length >= MAX_SUGGESTIONS) break;
    const cfg = getCategoryConfig(cat.category);
    const index = await getCategoryIndex(cat.category);
    for (const def of cfg.priorities.slice(0, 2)) {
      if (suggestions.length >= MAX_SUGGESTIONS) break;
      const covered = index.products.filter((p) => mentionCount(p.evidence[def.attribute]) >= SUGGESTION_MIN_MENTIONS).length;
      if (covered < SUGGESTION_MIN_PRODUCTS_WITH_EVIDENCE) continue;
      suggestions.push({
        label: `Best ${cfg.label.toLowerCase()} for ${def.label.toLowerCase()}`,
        href: `/find?category=${cat.category}&priority=${def.key}`,
      });
    }
  }
  return suggestions;
}

// The home page's numbers and featured products only change when an import runs, so they are
// kept in memory for five minutes per server instance instead of being read on every view.
const loadHomeData = ttlMemo(
  async () => {
    const [stats, categories, mostReviewed, photoProducts] = await Promise.all([
      getCatalogStats(),
      getPopulatedCategories(),
      getMostReviewed(MOST_REVIEWED_MAX_CARDS, MOST_REVIEWED_MIN_REVIEWS),
      getProductsWithPhotos(12),
    ]);
    const suggestions = await buildSearchSuggestions(categories);
    return { stats, categories, mostReviewed, photoProducts, suggestions };
  },
  5 * 60 * 1000,
  () => "home",
);

export default async function Home() {
  const { stats, categories, mostReviewed, photoProducts, suggestions } = await loadHomeData();

  return (
    <div className="flex flex-col gap-20 pb-20">
      <section className="border-b-2 border-[var(--color-ink)] bg-[var(--color-bg-sunken)]">
        <div className="max-w-5xl mx-auto px-4 pt-12 sm:pt-16 pb-10 flex flex-col items-center text-center gap-6">
          <span className="sparkle-badge sticker-tilt">
            <span className="badge badge-lime shine border-2 border-[var(--color-ink)] shadow-[var(--shadow-pop-sm)] text-sm px-4 py-1.5">
              Reviews that matter to you
            </span>
            <Sparkle className="sparkle s1" />
            <Sparkle className="sparkle s2" />
            <Sparkle className="sparkle s3" />
            <Sparkle className="sparkle s4" />
            <Sparkle className="sparkle s5" />
          </span>
          <h1 className="text-5xl sm:text-6xl font-serif-heading leading-[1.02] max-w-3xl">
            Find your next favorite.{" "}
            <span className="text-[var(--color-primary-dark)]">Backed by real reviews.</span>
          </h1>
          <p className="text-[var(--color-text-muted)] max-w-xl text-base">
            Tell us what matters to you. RateIt reads real reviews, shows what fits and what is a
            trade-off, and links every claim to who said it.
          </p>
          <div className="w-full max-w-2xl">
            <HeroSearch suggestions={suggestions} />
          </div>
          <Link href="/find" className="text-sm font-semibold text-[var(--color-primary-dark)] underline">
            Or pick your priorities instead, no AI required
          </Link>
        </div>

        {photoProducts.length > 0 && (
          <div className="photo-slider pb-10" aria-label="Real products in the catalog">
            <ul className="photo-slider-track">
              {[...photoProducts, ...photoProducts].map((product, i) => (
                <li key={`${product.id}-${i}`} aria-hidden={i >= photoProducts.length ? true : undefined}>
                  <Link
                    href={`/products/${product.id}`}
                    tabIndex={i >= photoProducts.length ? -1 : undefined}
                    className="card card-interactive flex items-center justify-center p-2 w-36 h-36 sm:w-44 sm:h-44 overflow-hidden"
                    title={product.name}
                  >
                    <ProductPhoto
                      photo={product.images.find((img) => img.kind === "official") ?? product.images[0]}
                      category={product.category}
                      name={product.name}
                      className="w-full h-full rounded-[calc(var(--radius-card)-0.4rem)]"
                    />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {categories.length > 0 && (
        <section className="max-w-5xl mx-auto px-4 flex flex-col gap-5">
          <div className="flex items-baseline justify-between gap-3 flex-wrap">
            <h2 className="text-2xl font-serif-heading">Browse by category</h2>
            <Link href="/find" className="text-sm font-medium text-[var(--color-primary-dark)] underline">
              See all products
            </Link>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {categories.map((cat, index) => {
              const badgeClass = TILE_BADGES[index % TILE_BADGES.length];
              return (
                <Link
                  key={cat.category}
                  href={`/find?category=${cat.category}`}
                  className="card card-interactive group p-5 flex items-center gap-4"
                >
                  <CategoryIcon category={cat.category} className="w-14 h-14" />
                  <div className="flex flex-col gap-1.5">
                    <p className="font-medium text-[var(--color-text)]">{cat.label}</p>
                    <span
                      className={`badge ${badgeClass} self-start border-2 border-[var(--color-ink)] shadow-[var(--shadow-pop-sm)]`}
                    >
                      {cat.count} product{cat.count === 1 ? "" : "s"}
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {mostReviewed.length > 0 && (
        <section className="max-w-5xl mx-auto px-4 flex flex-col gap-5">
          <div className="flex items-baseline justify-between gap-3 flex-wrap">
            <h2 className="text-2xl font-serif-heading">Most reviewed</h2>
            <Link href="/find" className="text-sm font-medium text-[var(--color-primary-dark)] underline">
              Find what fits you
            </Link>
          </div>
          <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {mostReviewed.map(({ product, rating }) => (
              <li key={product.id}>
                <Link
                  href={`/products/${product.id}`}
                  className="card card-interactive flex flex-col gap-3 p-4 h-full"
                >
                  <ProductPhoto
                    photo={product.images.find((img) => img.kind === "official") ?? product.images[0]}
                    category={product.category}
                    name={product.name}
                    className="w-14 h-14"
                  />
                  <div>
                    <p className="font-serif-heading text-lg leading-tight">{shortProductName(product.name)}</p>
                    <p className="text-xs text-[var(--color-text-muted)] mt-0.5">{product.brand}</p>
                  </div>
                  <div className="mt-auto flex flex-col gap-1">
                    <p className="text-sm text-[var(--color-text)]">
                      {rating.average !== null
                        ? `${rating.average} / 5 (${rating.sampleSize} of ${rating.totalReviews} RateIt reviews)`
                        : `${rating.totalReviews} RateIt reviews, not enough rated yet`}
                    </p>
                    {product.retailerRatingCount !== null && (
                      <p className="text-xs text-[var(--color-text-muted)]">
                        {product.retailerRatingSource ?? "Retailer"} total: {product.retailerRatingCount} ratings
                      </p>
                    )}
                    <p className="text-sm font-medium text-[var(--color-text)]">
                      {formatPrice(product)}
                      {priceDisplayLabel(product) && (
                        <span className="font-normal text-[var(--color-text-muted)]" title={product.priceText ?? undefined}>
                          {" "}&middot; {priceDisplayLabel(product)}
                        </span>
                      )}
                    </p>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="max-w-5xl mx-auto px-4">
        <div className="card p-6 sm:p-8 flex flex-col gap-3">
          <h2 className="text-xl font-serif-heading">Why trust these reviews</h2>
          <p className="text-sm text-[var(--color-text)] max-w-2xl">
            Every product shown has verified U.S. availability, a USD listed price from the
            source (labeled with its date) or an honest &ldquo;Price unavailable,&rdquo; and
            reviews that link back to the product&apos;s Amazon page. Today that is <strong>{stats.totalReviews} reviews</strong>{" "}
            across <strong>{stats.totalProducts} products</strong>.
          </p>
          <Link href="/trust" className="text-sm font-semibold text-[var(--color-primary-dark)] underline self-start">
            See Trust and sources for the full picture
          </Link>
        </div>
      </section>

      <section className="max-w-5xl mx-auto px-4 grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="card p-5">
          <h3 className="font-medium">Without RateIt</h3>
          <ul className="mt-3 flex flex-col gap-2 text-sm text-[var(--color-text-muted)]">
            <li>You read a star average that hides who it worked for.</li>
            <li>You open five tabs across a store, a forum, and a video site.</li>
            <li>You guess which reviewer is actually like you.</li>
          </ul>
        </div>
        <div className="rounded-[var(--radius-card)] border-2 border-[var(--color-ink)] bg-[var(--color-primary-bg)] p-5 shadow-[var(--shadow-pop)]">
          <h3 className="font-medium text-[var(--color-primary-dark)]">With RateIt</h3>
          <ul className="mt-3 flex flex-col gap-2 text-sm text-[var(--color-text)]">
            <li>You pick what matters to you: comfort, travel, battery, and more.</li>
            <li>We show what fits you and what is a trade-off, from what reviewers actually wrote.</li>
            <li>Every line links to where it came from, or says &ldquo;not stated&rdquo;.</li>
          </ul>
        </div>
      </section>

      <ExtensionTeaser />

      <section className="max-w-5xl mx-auto px-4">
        <div className="card p-6 sm:p-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-serif-heading">Ready to see it for yourself?</h2>
            <p className="text-sm text-[var(--color-text-muted)] mt-1">
              Three clicks, under a minute, with real reviews.
            </p>
          </div>
          <Link
            href="/find"
            className="btn-pop bg-[var(--color-primary-dark)] text-white px-6 py-3 text-sm whitespace-nowrap"
          >
            Find what fits you
          </Link>
        </div>
      </section>
    </div>
  );
}
