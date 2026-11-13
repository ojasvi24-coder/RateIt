import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import {
  computeInsight,
  getAggregateRating,
  getCategoryConfig,
  getProduct,
  productsForCategory,
  rankProducts,
  reviewsForProduct,
} from "@/lib/matching";
import { prisma } from "@/lib/db";
import { customerFacingWhere } from "@/lib/matching/eligibility";
import { formatPrice, priceDisplayLabel } from "@/lib/formatPrice";
import type { PriorityKey } from "@/lib/types";
import { FitBadge } from "@/components/FitBadge";
import { ReviewCard } from "@/components/ReviewCard";
import { ReviewGroupList } from "@/components/ReviewGroupList";
import { ConflictPanel } from "@/components/ConflictPanel";
import { ProductPhoto } from "@/components/ProductPhoto";
import { AiProductSummary } from "@/components/AiProductSummary";
import { CustomerPhotoGallery } from "@/components/CustomerPhotoGallery";
import { RealDataChip } from "@/components/RealDataChip";
import { SaveButton } from "@/components/SaveButton";
import { CompareToggleButton } from "@/components/CompareToggleButton";
import type { Review, SourceType } from "@/lib/types";

const SOURCE_TYPE_ORDER: SourceType[] = ["marketplace", "forum", "video", "creator"];
const SOURCE_TYPE_HEADINGS: Record<SourceType, string> = {
  marketplace: "From marketplaces",
  forum: "From forums",
  video: "From video reviews",
  creator: "From independent creators",
};

function groupBySourceType(reviews: Review[]): { sourceType: SourceType; reviews: Review[] }[] {
  return SOURCE_TYPE_ORDER.map((sourceType) => ({
    sourceType,
    reviews: reviews.filter((r) => r.sourceType === sourceType),
  })).filter((group) => group.reviews.length > 0);
}

export async function generateStaticParams() {
  const products = await prisma.product.findMany({ where: customerFacingWhere(), select: { slug: true } });
  return products.map((p) => ({ id: p.slug }));
}

export default async function ProductPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ p?: string }>;
}) {
  const { id } = await params;
  const { p } = await searchParams;
  const product = await getProduct(id);
  if (!product) notFound();

  const categoryConfig = getCategoryConfig(product.category);
  const allPriorityKeys = categoryConfig.priorities.map((d) => d.key);
  const defaultPriorities = allPriorityKeys.slice(0, 3);

  const parsedPriorities = p
    ?.split(",")
    .map((s) => s.trim())
    .filter((s): s is PriorityKey => allPriorityKeys.includes(s));
  const priorities = parsedPriorities && parsedPriorities.length > 0 ? parsedPriorities : defaultPriorities;

  const [insight, reviews, rating] = await Promise.all([
    computeInsight({ productId: id, priorities }),
    reviewsForProduct(id),
    getAggregateRating(id),
  ]);

  const matchedReviewIds = new Set(insight.matchReasons.map((m) => m.reviewId));
  const matchReasonByReviewId = new Map(insight.matchReasons.map((m) => [m.reviewId, m.reason]));

  const peopleLikeYouReviews = reviews.filter((r) => matchedReviewIds.has(r.id));
  const otherReviews = reviews.filter((r) => !matchedReviewIds.has(r.id));
  const otherReviewsBySource = groupBySourceType(otherReviews);

  const categoryProducts = await productsForCategory(product.category);
  const ranked = await rankProducts(
    categoryProducts.map((prod) => prod.id),
    priorities,
  );
  const betterFit = ranked.find((row) => row.productId !== id && row.insight.score > insight.score);
  const betterFitProduct = betterFit ? categoryProducts.find((prod) => prod.id === betterFit.productId) : undefined;

  const priorityQuery = priorities.join(",");
  const photo = product.images.find((img) => img.kind === "official") ?? product.images[0];

  return (
    <div className="max-w-3xl mx-auto px-4 py-10 flex flex-col gap-10">
      <div className="flex flex-col sm:flex-row gap-6 items-start">
        {photo ? (
          <div className="card p-2 w-40 h-40 shrink-0 overflow-hidden">
            <ProductPhoto
              photo={photo}
              category={product.category}
              name={product.name}
              className="w-full h-full rounded-[var(--radius-card)]"
            />
          </div>
        ) : (
          <div className="card flex flex-col items-center justify-center gap-2 p-6 w-40 h-40 shrink-0">
            <ProductPhoto photo={undefined} category={product.category} name={product.name} className="w-20 h-20" />
            <span className="text-[0.65rem] text-[var(--color-text-muted)] text-center leading-tight">
              Placeholder illustration, no real photo exists for this product
            </span>
          </div>
        )}
        <div>
          <div className="flex items-start justify-between gap-3">
            <p className="text-sm text-[var(--color-text-muted)]">{product.brand}</p>
            <div className="flex items-center gap-2">
              <CompareToggleButton productId={product.id} />
              <SaveButton productId={product.id} />
            </div>
          </div>
          {product.retailerRatingSource ? (
            <p className="mt-1">
              <RealDataChip source={product.retailerRatingSource} />
            </p>
          ) : null}
          <h1 className="text-4xl font-serif-heading mt-1">{product.name}</h1>
          <p className="mt-2 text-[var(--color-text)]">{product.summary}</p>
          <p className="mt-2 text-sm text-[var(--color-text-muted)]">
            {formatPrice(product)}
            {priceDisplayLabel(product) ? ` · ${priceDisplayLabel(product)}` : ""}
            {rating.average !== null
              ? ` · ${rating.average} out of 5 average (${rating.sampleSize} of ${rating.totalReviews} reviews rated, our data only, normalized to /5)`
              : ` · Not enough rated reviews yet (${rating.totalReviews} reviews on file)`}
          </p>
          {product.priceText ? (
            <p className="mt-1 text-xs text-[var(--color-text-muted)]">As recorded in source: {product.priceText}</p>
          ) : null}
        </div>
      </div>

      <Suspense fallback={null}>
        <AiProductSummary productId={id} />
      </Suspense>

      <section aria-labelledby="verdict-heading" className="flex flex-col gap-3">
        <h2 id="verdict-heading" className="text-2xl font-serif-heading">
          Verdict for your priorities
        </h2>
        <div className="flex items-center gap-3 flex-wrap">
          <FitBadge label={insight.overallFitLabel} />
          <p className="text-sm text-[var(--color-text)]">{insight.overallSummary}</p>
        </div>
        <ul className="flex flex-wrap gap-1.5">
          {priorities.map((key) => {
            const def = categoryConfig.priorities.find((d) => d.key === key);
            return (
              <li
                key={key}
                className="text-xs rounded-full border border-[var(--color-border)] px-2 py-0.5 text-[var(--color-text-muted)]"
              >
                {def?.label ?? key}
              </li>
            );
          })}
        </ul>
      </section>

      {insight.goodFit.length > 0 && (
        <section aria-labelledby="good-fit-heading" className="flex flex-col gap-3">
          <h2 id="good-fit-heading" className="text-2xl font-serif-heading">
            Good fit
          </h2>
          <ul className="flex flex-col gap-2">
            {insight.goodFit.map((fit) => (
              <li key={fit.attribute} className="flex items-start gap-2">
                <FitBadge label="good_fit" />
                <span className="text-sm text-[var(--color-text)]">{fit.summary}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {insight.tradeOffs.length > 0 && (
        <section aria-labelledby="tradeoffs-heading" className="flex flex-col gap-3">
          <h2 id="tradeoffs-heading" className="text-2xl font-serif-heading">
            Trade-offs
          </h2>
          <ul className="flex flex-col gap-2">
            {insight.tradeOffs.map((fit) => (
              <li key={fit.attribute} className="flex items-start gap-2">
                <FitBadge label={fit.label === "mixed" ? "mixed" : "trade_off"} />
                <span className="text-sm text-[var(--color-text)]">{fit.summary}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {product.specs && Object.keys(product.specs).length > 0 && (
        <section aria-labelledby="specs-heading" className="flex flex-col gap-3">
          <h2 id="specs-heading" className="text-2xl font-serif-heading">
            Specifications
          </h2>
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-sm">
            {Object.entries(product.specs).map(([label, value]) => (
              <div key={label} className="flex justify-between gap-3 border-b border-[var(--color-border)] py-1.5">
                <dt className="text-[var(--color-text-muted)]">{label}</dt>
                <dd className="font-medium text-[var(--color-text)] text-right">{value}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      <ConflictPanel conflicts={insight.conflicts} category={product.category} />

      <CustomerPhotoGallery reviews={reviews} />

      {peopleLikeYouReviews.length > 0 && (
        <section aria-labelledby="people-like-you-heading" className="flex flex-col gap-4">
          <h2 id="people-like-you-heading" className="text-2xl font-serif-heading">
            People like you found
          </h2>
          <ul className="flex flex-col gap-3">
            {peopleLikeYouReviews.map((review) => (
              <ReviewCard
                key={review.id}
                review={review}
                category={product.category}
                matchReason={matchReasonByReviewId.get(review.id)}
              />
            ))}
          </ul>
        </section>
      )}

      {otherReviewsBySource.length > 0 && (
        <section aria-labelledby="more-reviews-heading" className="flex flex-col gap-6">
          <h2 id="more-reviews-heading" className="text-2xl font-serif-heading">
            More reviews, by source
          </h2>
          {otherReviewsBySource.map((group) => (
            <div key={group.sourceType} className="flex flex-col gap-3">
              <h3 className="text-sm font-semibold text-[var(--color-text-muted)] uppercase tracking-wide">
                {SOURCE_TYPE_HEADINGS[group.sourceType]} ({group.reviews.length})
              </h3>
              <ReviewGroupList reviews={group.reviews} category={product.category} />
            </div>
          ))}
        </section>
      )}

      {insight.notStated.length > 0 && (
        <section aria-labelledby="not-stated-heading" className="flex flex-col gap-3">
          <h2 id="not-stated-heading" className="text-2xl font-serif-heading">
            Not stated
          </h2>
          <ul className="flex flex-col gap-2">
            {insight.notStated.map((item) => (
              <li
                key={item.attribute}
                className="text-sm text-[var(--color-text-muted)] border border-dashed border-[var(--color-border)] rounded-md px-3 py-2"
              >
                {item.reason}
              </li>
            ))}
          </ul>
        </section>
      )}

      {betterFitProduct && (
        <section
          aria-labelledby="better-fit-heading"
          className="rounded-lg border border-[var(--color-primary)] bg-[var(--color-primary-bg)] p-5 flex flex-col gap-2"
        >
          <h2 id="better-fit-heading" className="text-xl font-serif-heading">
            Better fit for your priorities
          </h2>
          <p className="text-sm text-[var(--color-text)]">
            {betterFitProduct.name} scores higher for the priorities you chose.
          </p>
          <Link
            href={`/products/${betterFitProduct.id}?p=${priorityQuery}`}
            className="text-sm font-medium text-[var(--color-primary-dark)] underline"
          >
            See {betterFitProduct.name}
          </Link>
        </section>
      )}

      <Link
        href={`/compare?ids=${id}&p=${priorityQuery}&category=${product.category}`}
        className="text-sm font-medium text-[var(--color-blue)] underline"
      >
        Open in compare
      </Link>
    </div>
  );
}
