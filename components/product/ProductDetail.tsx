import Link from "next/link";
import { Suspense } from "react";
import type { loadProductPageData } from "@/lib/products/pageData";
import { communityCue } from "@/lib/community/validation";
import { formatPrice, isHandCheckedPrice, priceDisplayLabel } from "@/lib/formatPrice";
import { amazonSearchTerm, shortProductName } from "@/lib/productDisplayName";
import type { FitLabel } from "@/lib/types";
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

type PageData = NonNullable<Awaited<ReturnType<typeof loadProductPageData>>>;

/**
 * Everything RateIt knows about one product, laid out like the design's product window: photo and
 * key facts, the AI summary, Ask about this product, the verdict per priority, then the reviews.
 * Rendered both as the full product page and inside the window that opens over the ranked list.
 */
export function ProductDetail({ data, headingLevel = "h1" }: { data: PageData; headingLevel?: "h1" | "h2" }) {
  const { row, product, config, insight, rating, betterFit, imported, community, explanations } = data;
  const priorities = data.priorities.filter((key) => config.priorities.some((d) => d.key === key));
  const priorityQuery = priorities.join(",");
  const photo = product.images.find((img) => img.kind === "official") ?? product.images[0];
  const Title = headingLevel;
  const priceLabel = priceDisplayLabel(product);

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

  // One card per chosen priority: its verdict and the sentence behind it, or "Not stated".
  const perPriority = priorities.map((key) => {
    const def = config.priorities.find((d) => d.key === key);
    const fit = [...insight.goodFit, ...insight.tradeOffs].find((f) => f.priorityKey === key || f.attribute === def?.attribute);
    const missing = insight.notStated.find((n) => n.attribute === def?.attribute);
    const label: FitLabel = fit ? fit.label : "not_enough_reviews";
    const raw = fit ? fit.summary.replace(/^(Good fit|Trade-off|Mixed): /, "") : (missing?.reason ?? "No review mentions this yet.");
    const note = raw.charAt(0).toUpperCase() + raw.slice(1);
    return { key, label: def?.label ?? key, fit: label, note };
  });
  const goodCount = perPriority.filter((p) => p.fit === "good_fit").length;
  const tradeCount = perPriority.filter((p) => p.fit === "trade_off" || p.fit === "mixed").length;
  const lead = explanations.find((e) => e.kind === "strength") ?? explanations[0];

  return (
    <div className="flex flex-col gap-7">
      {/* top: image + key facts */}
      <div className="flex flex-wrap gap-7 items-stretch">
        <div className="relative w-full sm:w-[300px] sm:flex-[0_0_300px] h-[280px] sm:h-[300px] rounded-[26px] overflow-hidden bg-white product-frame flex items-center justify-center">
          <ProductPhoto photo={photo} category={product.category} name={product.name} className="w-[240px] h-[240px] sm:w-[260px] sm:h-[260px]" contain px={520} />
        </div>
        <div className="flex-[1_1_320px] min-w-0 flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <FitBadge label={insight.overallFitLabel} />
            <RealDataChip source={product.retailerRatingSource} />
          </div>
          <Title className="m-0 text-[clamp(28px,3vw,34px)] font-light leading-[1.1]">{product.name}</Title>
          <span className="text-sm text-[var(--color-text-muted)]">
            {product.brand} · <span className="text-[var(--color-text)] font-medium">{formatPrice(product)}</span>
            {priceLabel && <span title={product.priceText ?? undefined}> · {priceLabel}</span>}
          </span>
          {lead && (
            <p className="m-0 text-[15px] leading-[1.55]">
              <strong className="font-semibold">{lead.kind === "strength" ? "Good for you:" : "Trade-off:"}</strong> {lead.text}
            </p>
          )}
          <span className="mono text-[10px]">
            {rating.average !== null
              ? `${rating.average} out of 5 average · ${rating.sampleSize} of ${rating.totalReviews} reviews rated, our data only, normalized to /5`
              : `Not enough rated reviews yet · ${rating.totalReviews} reviews on file`}
          </span>
          <div className="flex flex-wrap gap-2 mt-auto pt-2">
            <ShopButton productId={product.id} variant="dark" />
            <CompareToggleButton productId={product.id} />
            <SaveButton productId={product.id} className="h-[46px] px-[18px] text-sm" />
          </div>
          <ReportLinkButton productId={product.id} searchTerm={amazonSearchTerm(product.brand, product.name)} />
          <p className="m-0 max-w-md text-xs text-[var(--color-text-muted)]">
            {isHandCheckedPrice(product)
              ? "This price was checked on Amazon on the date shown. Amazon can change it at any time."
              : "This is a listed price from a dated snapshot, so Amazon's price today may differ. Use the button above to see it."}
            {product.priceText ? ` As recorded in source: ${product.priceText}.` : ""}
          </p>
        </div>
      </div>

      {product.summary && <p className="m-0 text-[15px] leading-[1.6] text-[var(--color-text-muted)]">{product.summary}</p>}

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

      <section aria-labelledby="verdict-heading" className="flex flex-col gap-3.5">
        <h2 id="verdict-heading" className="m-0 text-[28px] font-light">
          Verdict for your priorities
        </h2>
        <div className="flex flex-wrap items-center gap-2.5">
          <FitBadge label={insight.overallFitLabel} />
          <span className="text-sm text-[var(--color-text-muted)]">
            {goodCount} good fit, {tradeCount} trade-off{tradeCount === 1 ? "" : "s"} for your priorities.
          </span>
        </div>
        <ul className="grid grid-cols-[repeat(auto-fit,minmax(min(240px,100%),1fr))] gap-2.5 list-none p-0 m-0">
          {perPriority.map((p) => (
            <li key={p.key} className="rounded-[20px] bg-white/60 border border-white/90 px-4 py-3.5 flex flex-col gap-2">
              <span className="text-sm font-medium">{p.label}</span>
              <FitBadge label={p.fit} emptyText="Not stated" size="sm" className="self-start" />
              <span className="text-[13px] leading-[1.5] text-[var(--color-text-muted)]">{p.note}</span>
            </li>
          ))}
        </ul>
        {explanations.length > 0 && (
          <ul className="flex flex-col gap-1 text-sm list-none p-0 m-0" aria-label="Evidence behind this verdict">
            {explanations.map((e) => (
              <li key={e.text}>
                <span className={e.kind === "strength" ? "hl-good" : "hl-warn"}>{e.kind === "strength" ? "Good for you:" : "Trade-off:"}</span> {e.text}
              </li>
            ))}
          </ul>
        )}
      </section>

      {product.specs && Object.keys(product.specs).length > 0 && (
        <section aria-labelledby="specs-heading" className="flex flex-col gap-3">
          <h2 id="specs-heading" className="m-0 text-[28px] font-light">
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
          <h2 id="not-stated-heading" className="m-0 text-[28px] font-light">
            Not stated
          </h2>
          <ul className="flex flex-col gap-2 list-none p-0 m-0">
            {insight.notStated.map((item) => (
              <li key={item.attribute} className="text-sm text-[var(--color-text-muted)] border border-dashed border-[var(--color-border-strong)] rounded-2xl px-4 py-2.5">
                {item.reason}
              </li>
            ))}
          </ul>
        </section>
      )}

      {betterFit && (
        <section aria-labelledby="better-fit-heading" className="rounded-[26px] bg-[rgba(225,214,255,.7)] border border-white/90 px-6 py-5 flex flex-col gap-2">
          <h2 id="better-fit-heading" className="m-0 text-2xl font-light">
            Better fit for your priorities
          </h2>
          <p className="m-0 text-sm">{shortProductName(betterFit.name)} scores higher for the priorities you chose.</p>
          <Link href={`/products/${betterFit.slug}?p=${priorityQuery}`} className="text-sm font-medium underline self-start">
            See {shortProductName(betterFit.name)}
          </Link>
        </section>
      )}

      <Link href={`/compare?ids=${product.id}&p=${priorityQuery}&category=${product.category}`} className="text-sm font-medium underline self-start">
        Open in compare
      </Link>
    </div>
  );
}
