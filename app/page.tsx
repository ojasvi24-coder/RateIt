import Link from "next/link";
import { HeroSearch } from "@/components/HeroSearch";
import { HeroMascot } from "@/components/mascot/HeroMascot";
import { ProductIllustration } from "@/components/illustrations/ProductIllustration";
import { getCatalogStats, getTopProducts } from "@/lib/catalogStats";
import { getAllCategoryConfigs } from "@/lib/matching/categories";

export const dynamic = "force-dynamic";

const SOURCE_LABELS: Record<string, string> = {
  marketplace: "marketplace",
  forum: "forum",
  video: "video",
  creator: "creator",
};

const TILE_BADGES = ["badge-purple", "badge-coral", "badge-sunshine", "badge-mint"] as const;

export default async function Home() {
  const [stats, topProducts] = await Promise.all([getCatalogStats(), getTopProducts(4)]);
  const sourceTypesPresent = Object.entries(stats.sourceTypeCounts).filter(([, count]) => count > 0);
  const categories = getAllCategoryConfigs();

  return (
    <div className="flex flex-col gap-20 pb-20">
      <section className="border-b border-[var(--color-border)] bg-[var(--color-bg-sunken)]">
        <div className="max-w-3xl mx-auto px-4 pt-16 pb-14 flex flex-col items-center text-center gap-6">
          <span className="eyebrow">Reviews that matter to you</span>
          <h1 className="text-5xl sm:text-6xl font-serif-heading leading-[1.05] max-w-2xl flex items-center justify-center gap-3 flex-wrap">
            Find your next favorite. Backed by real reviews.
            <HeroMascot />
          </h1>
          <p className="text-[var(--color-text-muted)] max-w-xl text-base">
            Describe what you need, or search a product by name. RateIt reads the reviews
            stored in its own database, matches them to your priorities, and tells you what
            fits, what is a trade-off, and who said it, always with a link to the source.
          </p>
          <HeroSearch />
          <Link
            href="/find"
            className="text-sm font-medium text-[var(--color-primary-dark)] underline"
          >
            Or pick your priorities instead, no AI required
          </Link>
        </div>
      </section>

      <section className="max-w-5xl mx-auto px-4 flex flex-col gap-5">
        <div className="flex items-baseline justify-between gap-3 flex-wrap">
          <h2 className="text-2xl font-serif-heading">Browse by category</h2>
          <Link href="/find" className="text-sm font-medium text-[var(--color-primary-dark)] underline">
            See all products
          </Link>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {categories.map((cfg, index) => {
            const count = stats.categoryCounts[cfg.category] ?? 0;
            const badgeClass = TILE_BADGES[index % TILE_BADGES.length];
            return (
              <Link
                key={cfg.category}
                href={`/find?category=${cfg.category}`}
                className="card card-interactive group p-5 flex items-center gap-4"
              >
                <ProductIllustration category={cfg.category} className="w-14 h-14 shrink-0" />
                <div className="flex flex-col gap-1.5">
                  <p className="font-medium text-[var(--color-text)]">{cfg.label}</p>
                  {count > 0 ? (
                    <span className={`badge ${badgeClass} self-start`}>
                      {count} product{count === 1 ? "" : "s"} in our database
                    </span>
                  ) : (
                    <span className="text-xs text-[var(--color-text-muted)]">
                      No products yet. Request one or import real data.
                    </span>
                  )}
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      {topProducts.length > 0 && (
        <section className="max-w-5xl mx-auto px-4 flex flex-col gap-5">
          <div className="flex items-baseline justify-between gap-3 flex-wrap">
            <h2 className="text-2xl font-serif-heading">Highest rated in our database</h2>
            <Link href="/find" className="text-sm font-medium text-[var(--color-primary-dark)] underline">
              Find what fits you
            </Link>
          </div>
          <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {topProducts.map(({ product, rating }) => (
              <li key={product.id}>
                <Link
                  href={`/products/${product.id}`}
                  className="card card-interactive flex flex-col gap-3 p-4 h-full"
                >
                  <ProductIllustration category={product.category} className="w-14 h-14" />
                  <div>
                    <p className="font-serif-heading text-lg leading-tight">{product.name}</p>
                    <p className="text-xs text-[var(--color-text-muted)] mt-0.5">{product.brand}</p>
                  </div>
                  <p className="text-sm text-[var(--color-text)] mt-auto">
                    {rating.average !== null
                      ? `${rating.average} / 5 (${rating.sampleSize} of ${rating.totalReviews} reviews rated)`
                      : `${rating.totalReviews} reviews, not enough rated yet`}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="max-w-5xl mx-auto px-4">
        <div className="card p-6 sm:p-8 flex flex-col gap-4">
          <h2 className="text-xl font-serif-heading">What is actually connected right now</h2>
          <p className="text-sm text-[var(--color-text)] max-w-2xl">
            RateIt only claims coverage it can show you. Today that is{" "}
            <strong>{stats.totalReviews} reviews</strong> across{" "}
            <strong>{stats.totalProducts} products</strong>, stored in our own database.
            Most of this is illustrative sample data, not real customer reviews; any real,
            imported review carries its own source attribution and says so.{" "}
            {sourceTypesPresent.length > 0 && (
              <>
                They are tagged by source type (
                {sourceTypesPresent
                  .map(([type, count]) => `${count} ${SOURCE_LABELS[type] ?? type}`)
                  .join(", ")}
                ) so you can see where each claim says it came from.
              </>
            )}
          </p>
          <p className="text-sm text-[var(--color-text-muted)] max-w-2xl">
            There is no live Amazon or Google feed; a real Amazon dataset was imported
            once, locally, for development (see Trust and sources). Reddit has a real,
            working adapter that needs an operator to add API credentials. See{" "}
            <Link href="/trust" className="underline text-[var(--color-blue)]">
              Trust and sources
            </Link>{" "}
            for exactly what each would need, and what{" "}
            <Link href="/ask" className="underline text-[var(--color-blue)]">
              Ask RateIt
            </Link>{" "}
            can and cannot do with what is here today.
          </p>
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
        <div className="rounded-[var(--radius-card)] border border-[var(--color-primary)] bg-[var(--color-primary-bg)] p-5">
          <h3 className="font-medium text-[var(--color-primary-dark)]">With RateIt</h3>
          <ul className="mt-3 flex flex-col gap-2 text-sm text-[var(--color-text)]">
            <li>You pick what matters to you: comfort, travel, battery, and more.</li>
            <li>We show reviews matched to your situation, from across sources.</li>
            <li>Every line links to where it came from, or says &ldquo;not stated&rdquo;.</li>
          </ul>
        </div>
      </section>

      <section className="max-w-5xl mx-auto px-4">
        <div className="card p-6 sm:p-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-serif-heading">Ready to see it for yourself?</h2>
            <p className="text-sm text-[var(--color-text-muted)] mt-1">
              Three clicks, under a minute, using illustrative sample data.
            </p>
          </div>
          <Link
            href="/find"
            className="rounded-full bg-[var(--color-primary-dark)] text-white px-6 py-3 text-sm font-medium whitespace-nowrap"
          >
            Find what fits you
          </Link>
        </div>
      </section>
    </div>
  );
}
