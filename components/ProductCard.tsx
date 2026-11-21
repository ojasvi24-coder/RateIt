"use client";

import Link from "next/link";
import type { AggregateRating, Insight, Product } from "@/lib/types";
import { formatPrice, priceDisplayLabel } from "@/lib/formatPrice";
import { amazonSearchTerm, shortProductName } from "@/lib/productDisplayName";
import { FitBadge } from "./FitBadge";
import { ProductPhoto } from "./ProductPhoto";
import { RealDataChip } from "./RealDataChip";
import { SaveButton } from "./SaveButton";
import { ShopButton } from "./ShopButton";
import { ReportLinkButton } from "./ReportLinkButton";
import { useCompareSelection } from "@/lib/compareSelection";

function verdictLine(insight: Insight): string {
  const good = insight.goodFit[0];
  const tradeOff = insight.tradeOffs[0];
  if (good && tradeOff) {
    return `Good fit: ${good.summary.replace(/^Good fit: /, "")} Trade-off: ${tradeOff.summary.replace(
      /^(Trade-off|Mixed): /,
      "",
    )}`;
  }
  if (good) return good.summary;
  if (tradeOff) return tradeOff.summary;
  return insight.overallSummary;
}

export function ProductCard({
  product,
  insight,
  rating,
  explanations,
}: {
  product: Product;
  insight: Insight;
  rating?: AggregateRating;
  /** Evidence that actually fed this product's ranking; shown instead of the generic verdict. */
  explanations?: { text: string; kind: "strength" | "tradeoff" }[];
}) {
  const { isSelected, toggle, ids, max } = useCompareSelection();
  const selected = isSelected(product.id);
  const compareDisabled = !selected && ids.length >= max;
  const photo = product.images.find((img) => img.kind === "official") ?? product.images[0];

  return (
    <li className="card card-interactive p-5 flex flex-col gap-3">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <ProductPhoto
            photo={photo}
            category={product.category}
            name={product.name}
            className="w-16 h-16 shrink-0 rounded-[var(--radius-card)]"
          />
          <div>
            <h3 className="font-serif-heading text-xl leading-tight" title={product.name}>
              {shortProductName(product.name)}
            </h3>
            <p className="text-sm text-[var(--color-text-muted)]">
              {product.brand}
              {` · ${formatPrice(product)}`}
              {priceDisplayLabel(product) && (
                <span title={product.priceText ?? undefined}> &middot; {priceDisplayLabel(product)}</span>
              )}
            </p>
            {product.retailerRatingSource ? <RealDataChip source={product.retailerRatingSource} /> : null}
          </div>
        </div>
        <div className="flex flex-col items-end gap-2">
          <FitBadge label={insight.overallFitLabel} />
          <SaveButton productId={product.id} />
        </div>
      </div>
      {explanations && explanations.length > 0 ? (
        <ul className="flex flex-col gap-1 text-sm text-[var(--color-text)]" aria-label="Why this ranks here">
          {explanations.map((e) => (
            <li key={e.text} className="flex gap-1.5">
              <span aria-hidden="true">{e.kind === "strength" ? "✓" : "⚠"}</span>
              <span>
                <span className="font-semibold">{e.kind === "strength" ? "Good for you: " : "Trade-off: "}</span>
                {e.text}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-[var(--color-text)]">{verdictLine(insight)}</p>
      )}
      <p className="text-xs text-[var(--color-text-muted)]">
        {rating && rating.average !== null
          ? `${rating.average} out of 5 average (${rating.sampleSize} of ${rating.totalReviews} reviews rated, our data only)`
          : `Not enough rated reviews yet (${rating?.totalReviews ?? 0} reviews on file)`}
      </p>
      <div className="flex items-center justify-between gap-3 mt-1">
        <Link
          href={`/products/${product.id}?p=${insight.priorities.join(",")}`}
          className="text-sm font-medium text-[var(--color-primary-dark)] underline"
        >
          See the verdict for your priorities
        </Link>
        <label
          className={`chip cursor-pointer ${
            selected
              ? "border-[var(--color-primary)] bg-[var(--color-primary-bg)] text-[var(--color-primary-dark)]"
              : "text-[var(--color-text-muted)]"
          } ${compareDisabled ? "opacity-50 cursor-not-allowed" : ""}`}
        >
          <input
            type="checkbox"
            checked={selected}
            disabled={compareDisabled}
            onChange={() => toggle(product.id)}
            className="sr-only"
          />
          {selected ? "In compare" : "Add to compare"}
        </label>
      </div>
      <div className="mt-1 flex flex-col items-start gap-1.5">
        <ShopButton productId={product.id} />
        <ReportLinkButton productId={product.id} searchTerm={amazonSearchTerm(product.brand, product.name)} />
      </div>
    </li>
  );
}
