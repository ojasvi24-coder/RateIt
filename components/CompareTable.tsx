import Link from "next/link";
import { PriceBlock } from "@/components/PriceBlock";
import { amazonSearchTerm, shortProductName } from "@/lib/productDisplayName";
import { buildFactRows, compareHighlights, HIGHLIGHT_LABEL, type FactRow, type Highlight } from "@/lib/compareRows";
import type { AggregateRating, AttributeFit, FitLabel, Insight, PriorityKey, Product } from "@/lib/types";
import { FitBadge } from "@/components/FitBadge";
import { ProductPhoto } from "@/components/ProductPhoto";
import { ShopButton } from "@/components/ShopButton";
import { ReportLinkButton } from "@/components/ReportLinkButton";
import { MIN_MENTIONS_FOR_CONFIDENCE } from "@/lib/ranking/evidence";
import type { CoverageRow } from "@/lib/compareCoverage";
import { StarRating } from "@/components/StarRating";

/** Ordering used only to mark which product has the strongest evidence for one priority row. It is
 * never the only signal: FitBadge pairs an icon with text, and "Best here" is text too. good_fit is
 * the clearest positive; mixed (real positive and negative evidence) is more informative than
 * trade_off alone; no evidence at all ranks last. */
const FIT_RANK: Record<FitLabel, number> = { good_fit: 3, mixed: 2, trade_off: 1, not_enough_reviews: 0 };

interface RowCell {
  label: FitLabel;
  fit: AttributeFit | undefined;
}

function rowCellFor(insight: Insight | undefined, priorityKey: PriorityKey): RowCell {
  const fit = [...(insight?.goodFit ?? []), ...(insight?.tradeOffs ?? [])].find((f) => f.priorityKey === priorityKey);
  return fit ? { label: fit.label, fit } : { label: "not_enough_reviews", fit: undefined };
}

/** The product(s) with the strongest evidence for one priority. Empty on a tie: never force a winner. */
function bestProductIds(cells: { productId: string; cell: RowCell }[]): Set<string> {
  const maxRank = Math.max(...cells.map((c) => FIT_RANK[c.cell.label]));
  const atMax = cells.filter((c) => FIT_RANK[c.cell.label] === maxRank);
  if (atMax.length === cells.length || maxRank === FIT_RANK.not_enough_reviews) return new Set();
  return new Set(atMax.map((c) => c.productId));
}

function HighlightBadge({ highlight }: { highlight: Highlight }) {
  return (
    <span className="badge border-2 border-[var(--color-ink)] bg-[var(--color-lime)] text-[var(--color-ink)]">
      <span aria-hidden="true">✓</span>
      {HIGHLIGHT_LABEL[highlight]}
    </span>
  );
}

function ProductHead({
  product,
  rating,
  highlights,
  priorities,
  onRemove,
  size,
}: {
  product: Product;
  rating: AggregateRating | undefined;
  highlights: Highlight[];
  priorities: PriorityKey[];
  onRemove: (id: string) => void;
  size: "sm" | "lg";
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex min-h-7 items-start justify-between gap-2">
        <div className="flex flex-wrap gap-1">
          {highlights.map((h) => (
            <HighlightBadge key={h} highlight={h} />
          ))}
        </div>
        <button
          type="button"
          onClick={() => onRemove(product.id)}
          aria-label={`Remove ${product.name} from comparison`}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 border-[var(--color-border-strong)] text-lg leading-none text-[var(--color-text-muted)] hover:border-[var(--color-ink)] hover:text-[var(--color-ink)]"
        >
          &times;
        </button>
      </div>
      <div className={`mx-auto flex aspect-square items-center justify-center overflow-hidden rounded-xl border border-[var(--color-border)] bg-white p-2 ${size === "lg" ? "w-32" : "w-28"}`}>
        <ProductPhoto
          photo={product.images.find((img) => img.kind === "official") ?? product.images[0]}
          category={product.category}
          name={product.name}
          className="h-full w-full object-contain"
        />
      </div>
      <p className="truncate text-[11px] font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">{product.brand}</p>
      <Link
        href={`/products/${product.id}?p=${priorities.join(",")}`}
        title={product.name}
        className="line-clamp-2 text-sm font-semibold leading-snug text-[var(--color-text)] hover:underline"
      >
        {shortProductName(product.name)}
      </Link>
      <StarRating value={rating?.average} count={rating?.totalReviews} />
      <PriceBlock product={product} size="lg" />
      <ShopButton productId={product.id} className="w-full justify-center" />
      <ReportLinkButton productId={product.id} searchTerm={amazonSearchTerm(product.brand, product.name)} className="text-center" />
    </div>
  );
}

/** What to say when a product has no verdict for a priority: the real count, not a bare "no evidence". */
function thinEvidenceText(mentions: number | undefined): string {
  if (mentions && mentions > 0) {
    return `Only ${mentions} review${mentions === 1 ? "" : "s"} mention this, and we need at least ${MIN_MENTIONS_FOR_CONFIDENCE} to judge it.`;
  }
  return "No review mentions this priority for this product.";
}

function FitCell({ cell, best, evidenceCount, mentions }: { cell: RowCell; best: boolean; evidenceCount?: number; mentions?: number }) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <FitBadge label={cell.label} emptyText="No review evidence" />
        {best && <span className="text-xs font-semibold text-[var(--color-good)]">Best here</span>}
      </div>
      <p className="text-xs text-[var(--color-text-muted)]">
        {cell.fit
          ? `${cell.fit.summary}${evidenceCount != null ? ` (${evidenceCount} review${evidenceCount === 1 ? "" : "s"})` : ""}`
          : thinEvidenceText(mentions)}
      </p>
    </div>
  );
}

/**
 * The comparison itself, in marketplace style: a product card header per column (photo, brand,
 * title, stars, price, Shop), then grouped rows for the headline facts, the spec sheet, and how
 * each product's reviews fit the shopper's priorities. Facts come from catalog fields, so they
 * show with or without the review analysis (`insights` null shows a loading line for fit rows).
 */
export function CompareTable({
  products,
  ratings,
  priorities,
  priorityLabels,
  insights,
  onRemove,
  coverage = [],
}: {
  products: Product[];
  ratings: Record<string, AggregateRating | undefined>;
  priorities: PriorityKey[];
  priorityLabels: Record<string, string>;
  insights: Record<string, Insight> | null;
  onRemove: (id: string) => void;
  /** Reviews that mention each priority, per product (see lib/compareCoverage). */
  coverage?: CoverageRow[];
}) {
  const mentionsFor = (key: string, productId: string) => coverage.find((r) => r.key === key)?.perProduct[productId];
  const rows = buildFactRows(products, ratings);
  const glance = rows.filter((r) => r.group === "glance");
  const specs = rows.filter((r) => r.group === "specs");
  const highlights = compareHighlights(products, ratings);
  const columns = products.length + 1;

  const factRows = (list: FactRow[]) =>
    list.map((row) => (
      <tr key={row.label}>
        <th scope="row" className="w-40 bg-[var(--color-bg)] px-4 py-3 text-left align-top text-sm font-semibold text-[var(--color-text)]">
          {row.label}
        </th>
        {row.values.map((value, i) => (
          <td key={products[i].id} className={`border-l border-[var(--color-border)] px-4 py-3 align-top text-sm ${row.label === "Price" ? "font-bold" : ""}`}>
            {value}
          </td>
        ))}
      </tr>
    ));

  const sectionRow = (title: string) => (
    <tr>
      <th colSpan={columns} scope="colgroup" className="bg-[var(--color-bg-sunken)] px-4 py-2 text-left text-xs font-bold uppercase tracking-wider text-[var(--color-text-muted)]">
        {title}
      </th>
    </tr>
  );

  return (
    <section aria-labelledby="compare-table-heading" className="flex flex-col gap-3">
      <h2 id="compare-table-heading" className="text-2xl font-serif-heading">
        Side by side
      </h2>

      {/* Phones: one card per product, because a table that wide is hard to use at 375px. */}
      <div className="flex flex-col gap-4 sm:hidden">
        {products.map((product, index) => (
          <div key={product.id} className="card flex flex-col gap-4 p-4" data-testid="compare-card">
            <ProductHead product={product} rating={ratings[product.id]} highlights={highlights[product.id]} priorities={priorities} onRemove={onRemove} size="sm" />
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 border-t border-[var(--color-border)] pt-3 text-sm">
              {rows.map((row) => (
                <div key={row.label} className="contents">
                  <dt className="text-[var(--color-text-muted)]">{row.label}</dt>
                  <dd className="text-[var(--color-text)]">{row.values[index]}</dd>
                </div>
              ))}
            </dl>
            <div className="flex flex-col gap-3 border-t border-[var(--color-border)] pt-3">
              <p className="text-xs font-bold uppercase tracking-wider text-[var(--color-text-muted)]">How reviews fit your priorities</p>
              {!insights ? (
                <p className="text-sm text-[var(--color-text-muted)]">Reading the reviews...</p>
              ) : (
                priorities.map((key) => {
                  const cell = rowCellFor(insights[product.id], key);
                  const best = bestProductIds(products.map((p) => ({ productId: p.id, cell: rowCellFor(insights[p.id], key) }))).has(product.id);
                  return (
                    <div key={key} className="flex flex-col gap-1">
                      <span className="text-xs font-semibold text-[var(--color-text)]">{priorityLabels[key] ?? key}</span>
                      <FitCell cell={cell} best={best} mentions={mentionsFor(key, product.id)} />
                    </div>
                  );
                })
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Tablet and up: one table. */}
      <div className="hidden overflow-x-auto rounded-[var(--radius-card)] border-2 border-[var(--color-ink)] bg-[var(--color-bg-raised)] shadow-[var(--shadow-pop)] sm:block">
        <table className="w-full min-w-[560px] border-collapse text-sm" data-testid="compare-facts-table">
          <thead>
            <tr>
              <th scope="col" className="w-40 bg-[var(--color-bg)] px-4 py-4 text-left align-bottom text-xs font-bold uppercase tracking-wider text-[var(--color-text-muted)]">
                Compare
              </th>
              {products.map((product) => (
                <th key={product.id} scope="col" className="border-l border-[var(--color-border)] px-4 py-4 text-left align-top font-normal">
                  <ProductHead product={product} rating={ratings[product.id]} highlights={highlights[product.id]} priorities={priorities} onRemove={onRemove} size="lg" />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sectionRow("At a glance")}
            {factRows(glance)}
            {specs.length > 0 && sectionRow("Specs")}
            {factRows(specs)}
            {sectionRow("How reviews fit your priorities")}
            {priorities.map((key) => {
              const cells = insights ? products.map((p) => ({ productId: p.id, cell: rowCellFor(insights[p.id], key) })) : [];
              const best = cells.length > 0 ? bestProductIds(cells) : new Set<string>();
              return (
                <tr key={key}>
                  <th scope="row" className="w-40 bg-[var(--color-bg)] px-4 py-3 text-left align-top text-sm font-semibold text-[var(--color-text)]">
                    {priorityLabels[key] ?? key}
                  </th>
                  {products.map((product) => (
                    <td key={product.id} className="border-l border-[var(--color-border)] px-4 py-3 align-top">
                      {insights ? (
                        <FitCell cell={rowCellFor(insights[product.id], key)} best={best.has(product.id)} evidenceCount={rowCellFor(insights[product.id], key).fit?.supportingReviewIds.length} mentions={mentionsFor(key, product.id)} />
                      ) : (
                        <p className="text-xs text-[var(--color-text-muted)]">Reading the reviews...</p>
                      )}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <p className="text-xs text-[var(--color-text-muted)]">
        A price is shown only if it was checked in the last 30 days. Otherwise it says Price unavailable and when it was last checked. Use See today&apos;s price on Amazon to check.
      </p>
    </section>
  );
}
