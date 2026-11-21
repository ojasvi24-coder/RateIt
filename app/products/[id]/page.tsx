import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { loadProductPageData } from "@/lib/products/pageData";
import { getAuthorKey } from "@/lib/community/identity";
import { communityCue } from "@/lib/community/validation";
import { formatPrice, hasCurrentUsdPrice, isHandCheckedPrice, priceDisplayLabel } from "@/lib/formatPrice";
import { amazonSearchTerm } from "@/lib/productDisplayName";
import type { PriorityKey } from "@/lib/types";
import { FitBadge } from "@/components/FitBadge";
import { ConflictPanel } from "@/components/ConflictPanel";
import { ProductPhoto } from "@/components/ProductPhoto";
import { AiProductSummary } from "@/components/AiProductSummary";
import { RealDataChip } from "@/components/RealDataChip";
import { SaveButton } from "@/components/SaveButton";
import { CompareToggleButton } from "@/components/CompareToggleButton";
import { ShopButton } from "@/components/ShopButton";
import { ReportLinkButton } from "@/components/ReportLinkButton";
import { ProductReviews } from "@/components/ProductReviews";
import { AskPanel } from "@/components/AskPanel";

export default async function ProductPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ p?: string }>;
}) {
  const { id } = await params;
  const { p } = await searchParams;

  // Priorities named in the link, if any; the loader falls back to the category's first three.
  const requested = p?.split(",").map((s) => s.trim()).filter(Boolean) ?? [];
  const data = await loadProductPageData(id, requested as PriorityKey[], await getAuthorKey());
  if (!data) notFound();

  const { row, product, config, insight, rating, betterFit, imported, community, explanations } = data;
  const priorities = data.priorities.filter((key) => config.priorities.some((d) => d.key === key));
  const priorityQuery = priorities.join(",");
  const photo = product.images.find((img) => img.kind === "official") ?? product.images[0];

  // Attributes where reviewers disagree, from the evidence counts (no review rows are loaded).
  const disagreements = insight.tradeOffs
    .filter((fit) => fit.label === "mixed")
    .map((fit) => {
      const evidence = data.entry.evidence[fit.attribute];
      const label = config.priorities.find((d) => d.attribute === fit.attribute)?.label ?? fit.attribute;
      return {
        attribute: fit.attribute,
        positiveReviewIds: [],
        negativeReviewIds: [],
        summary: `${evidence?.positive?.n ?? 0} reviewers praise ${label.toLowerCase()} and ${evidence?.negative?.n ?? 0} criticize it.`,
      };
    });

  return (
    <div className="max-w-3xl mx-auto px-4 py-10 flex flex-col gap-10">
      <div className="flex flex-col sm:flex-row gap-6 items-start">
        {photo ? (
          <div className="card p-2 w-40 h-40 shrink-0 overflow-hidden">
            <ProductPhoto photo={photo} category={product.category} name={product.name} className="w-full h-full rounded-[var(--radius-card)]" />
          </div>
        ) : (
          <div className="card flex flex-col items-center justify-center gap-2 p-6 w-40 h-40 shrink-0">
            <ProductPhoto photo={undefined} category={product.category} name={product.name} className="w-20 h-20" />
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
            <span className={hasCurrentUsdPrice(product) ? "price-tag" : "price-tag price-tag-unavailable"}>{formatPrice(product)}</span>
            {priceDisplayLabel(product) ? ` ${priceDisplayLabel(product)}` : ""}
            {rating.average !== null
              ? ` · ${rating.average} out of 5 average (${rating.sampleSize} of ${rating.totalReviews} reviews rated, our data only, normalized to /5)`
              : ` · Not enough rated reviews yet (${rating.totalReviews} reviews on file)`}
          </p>
          {product.priceText && hasCurrentUsdPrice(product) ? <p className="mt-1 text-xs text-[var(--color-text-muted)]">As recorded: {product.priceText}</p> : null}
          <div className="mt-3 flex flex-col items-start gap-2">
            <ShopButton productId={product.id} />
            <ReportLinkButton productId={product.id} searchTerm={amazonSearchTerm(product.brand, product.name)} />
            <p className="max-w-md text-xs text-[var(--color-text-muted)]">
              {!hasCurrentUsdPrice(product)
                ? "We do not show a price because the last one we have is more than 30 days old. Use the button above to see today's price on Amazon."
                : isHandCheckedPrice(product)
                  ? "This price was checked on Amazon on the date shown. Amazon can change it at any time."
                  : "This price was checked in the last 30 days. Amazon can change it at any time."}
            </p>
          </div>
        </div>
      </div>

      <Suspense fallback={null}>
        <AiProductSummary
          source={{
            product,
            dbId: row.id,
            reviewVersion: row.reviewVersion,
            qualifyingReviewCount: row.qualifyingReviewCount,
            cached: row.aiSummary
              ? { payload: row.aiSummary.payload, reviewCountAtGen: row.aiSummary.reviewCountAtGen, generatedAt: row.aiSummary.generatedAt }
              : null,
          }}
        />
      </Suspense>

      <AskPanel
        mode="product"
        category={product.category}
        productIds={[product.id]}
        reviewVersions={{ [product.id]: row.reviewVersion }}
        priorities={priorities}
        priceCents={row.priceAmountCents}
      />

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
            const def = config.priorities.find((d) => d.key === key);
            return (
              <li key={key} className="text-xs rounded-full border border-[var(--color-border)] px-2 py-0.5 text-[var(--color-text-muted)]">
                {def?.label ?? key}
              </li>
            );
          })}
        </ul>
        {explanations.length > 0 && (
          <ul className="flex flex-col gap-1 text-sm text-[var(--color-text)]" aria-label="Evidence behind this verdict">
            {explanations.map((e) => (
              <li key={e.text}>
                <span aria-hidden="true">{e.kind === "strength" ? "✓ " : "⚠ "}</span>
                <span className="font-semibold">{e.kind === "strength" ? "Good for you: " : "Trade-off: "}</span>
                {e.text}
              </li>
            ))}
          </ul>
        )}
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

      <ConflictPanel conflicts={disagreements} category={product.category} />

      <ProductReviews
        slug={product.id}
        category={product.category}
        cue={communityCue(product.category)}
        initialCommunity={community.reviews}
        communityHasMore={community.hasMore}
        initialImported={imported.reviews}
        importedHasMore={imported.hasMore}
      />

      {insight.notStated.length > 0 && (
        <section aria-labelledby="not-stated-heading" className="flex flex-col gap-3">
          <h2 id="not-stated-heading" className="text-2xl font-serif-heading">
            Not stated
          </h2>
          <ul className="flex flex-col gap-2">
            {insight.notStated.map((item) => (
              <li key={item.attribute} className="text-sm text-[var(--color-text-muted)] border border-dashed border-[var(--color-border)] rounded-md px-3 py-2">
                {item.reason}
              </li>
            ))}
          </ul>
        </section>
      )}

      {betterFit && (
        <section aria-labelledby="better-fit-heading" className="rounded-lg border border-[var(--color-primary)] bg-[var(--color-primary-bg)] p-5 flex flex-col gap-2">
          <h2 id="better-fit-heading" className="text-xl font-serif-heading">
            Better fit for your priorities
          </h2>
          <p className="text-sm text-[var(--color-text)]">{betterFit.name} scores higher for the priorities you chose.</p>
          <Link href={`/products/${betterFit.slug}?p=${priorityQuery}`} className="text-sm font-medium text-[var(--color-primary-dark)] underline">
            See {betterFit.name}
          </Link>
        </section>
      )}

      <Link href={`/compare?ids=${id}&p=${priorityQuery}&category=${product.category}`} className="text-sm font-medium text-[var(--color-blue)] underline">
        Open in compare
      </Link>
    </div>
  );
}
