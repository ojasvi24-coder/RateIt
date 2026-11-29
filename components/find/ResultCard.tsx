"use client";

import Link from "next/link";
import { FitBadge } from "@/components/FitBadge";
import { ProductPhoto } from "@/components/ProductPhoto";
import { RealDataChip } from "@/components/RealDataChip";
import { SaveButton } from "@/components/SaveButton";
import { ShopButton } from "@/components/ShopButton";
import { ReportLinkButton } from "@/components/ReportLinkButton";
import { CompareToggleButton } from "@/components/CompareToggleButton";
import { formatPrice, priceDisplayLabel } from "@/lib/formatPrice";
import { amazonSearchTerm, shortProductName } from "@/lib/productDisplayName";
import type { AggregateRating, Insight, Product } from "@/lib/types";
import type { Explanation } from "./types";

function fallbackLine(insight: Insight): { lead: string; text: string } {
  const good = insight.goodFit[0];
  const trade = insight.tradeOffs[0];
  if (good) return { lead: "Good for you:", text: good.summary.replace(/^Good fit: /, "") };
  if (trade) return { lead: "Trade-off:", text: trade.summary.replace(/^(Trade-off|Mixed): /, "") };
  return { lead: "Not stated:", text: insight.overallSummary };
}

/**
 * One ranked product. The photo and text open the product window (an intercepted route, so the
 * ranked list stays put underneath); Save, Shop, Compare and the link report sit outside that link
 * so no control is nested in another.
 */
export function ResultCard({
  product,
  insight,
  rating,
  explanations,
  tint,
  priorityQuery,
}: {
  product: Product;
  insight: Insight;
  rating: AggregateRating;
  explanations: Explanation[];
  tint: string;
  priorityQuery: string;
}) {
  const photo = product.images.find((img) => img.kind === "official") ?? product.images[0];
  const name = shortProductName(product.name);
  const strengths = explanations.filter((e) => e.kind === "strength");
  const tradeoffs = explanations.filter((e) => e.kind === "tradeoff");
  const lead = strengths[0] ? { lead: "Good for you:", text: strengths[0].text } : tradeoffs[0] ? { lead: "Trade-off:", text: tradeoffs[0].text } : fallbackLine(insight);
  const more = explanations.filter((e) => e.text !== lead.text).slice(0, 2);
  const priceLabel = priceDisplayLabel(product);

  return (
    <li className="list-none">
      <article className="glass relative h-full box-border rounded-[30px] overflow-hidden bg-white/50 flex flex-col">
        <Link
          href={`/products/${product.id}?p=${priorityQuery}`}
          scroll={false}
          className="group flex flex-col flex-[1_1_auto] text-[var(--color-text)] hover:text-[var(--color-text)]"
        >
          <span className="relative flex items-center justify-center h-[200px] sm:h-[220px] w-full" style={{ background: tint }}>
            <ProductPhoto photo={photo} category={product.category} name={product.name} className="w-[180px] h-[180px] sm:w-[190px] sm:h-[190px]" contain px={460} />
            <span className="absolute left-3.5 top-3.5">
              <FitBadge label={insight.overallFitLabel} />
            </span>
          </span>
          <span className="px-5 pt-4 pb-1 flex flex-col gap-2.5 w-full box-border">
            <span className="flex flex-col gap-1.5">
              <span className="text-base font-medium leading-[1.3] group-hover:underline underline-offset-4" title={product.name}>
                {name}
              </span>
              <span className="text-[13px] text-[var(--color-text-muted)]">
                {product.brand} · {formatPrice(product)}
                {priceLabel && <span title={product.priceText ?? undefined}> · {priceLabel}</span>}
              </span>
              <RealDataChip source={product.retailerRatingSource} />
            </span>
            <span className="rounded-[18px] bg-white/55 border border-white/90 px-4 py-3 flex flex-col gap-2">
              <span className="text-sm leading-[1.55]">
                <strong className="font-semibold">{lead.lead}</strong> {lead.text}
              </span>
              {more.length > 0 && (
                <>
                  <span className="h-px bg-[rgba(30,26,34,.08)]" />
                  <span className="flex flex-col gap-1">
                    <span className="mono text-[10px]">Also from the reviews</span>
                    {more.map((e) => (
                      <span key={e.text} className="text-[13.5px] leading-[1.6] text-[#2E2834]">
                        <span className={e.kind === "strength" ? "hl-good" : "hl-warn"}>{e.kind === "strength" ? "Good for you:" : "Trade-off:"}</span> {e.text}
                      </span>
                    ))}
                  </span>
                </>
              )}
              <span className="mono text-[10px] text-[var(--color-text-soft)]">
                {rating.average !== null
                  ? `${rating.average.toFixed(1)} out of 5 average · ${rating.sampleSize} of ${rating.totalReviews} reviews rated, our data only`
                  : `Not enough rated reviews yet · ${rating.totalReviews} reviews on file`}
              </span>
            </span>
          </span>
        </Link>
        <SaveButton productId={product.id} productName={name} className="absolute right-3.5 top-3.5" />
        <div className="mt-auto px-5 pt-3 pb-5 flex flex-col gap-2.5">
          <div className="flex gap-2">
            <ShopButton productId={product.id} label="See price on Amazon" className="flex-1" />
            <CompareToggleButton productId={product.id} addLabel="+ Compare" />
          </div>
          <ReportLinkButton productId={product.id} searchTerm={amazonSearchTerm(product.brand, product.name)} />
        </div>
      </article>
    </li>
  );
}
